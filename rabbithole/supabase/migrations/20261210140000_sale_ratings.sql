-- Two-way star ratings after a sale. A sale in the app is a conversation
-- where both sides confirmed the handoff (confirm_item_handoff), not an
-- order, so a review can now hang off that conversation instead.
--
-- Owns:
--   1. reviews.conversation_id, one rating per party per conversation, and
--      order_id becoming optional (the seed's two order reviews stay valid).
--   2. submit_sale_rating(): the only way a client writes a review now.
--   3. confirm_item_handoff's completion note asking both sides to rate.

-- ===========================================================================
-- 1. Reviews hang off an order or a conversation
-- ===========================================================================

alter table public.reviews
  alter column order_id drop not null,
  add column conversation_id uuid references public.conversations (id) on delete set null,
  add constraint reviews_one_per_reviewer_per_conversation unique (conversation_id, reviewer_id),
  add constraint reviews_has_a_sale check (order_id is not null or conversation_id is not null);

-- The order branch is unchanged; a conversation review is checked by
-- submit_sale_rating(), which is the only writer.
create or replace function public.enforce_review_eligibility()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  ord public.orders%rowtype;
begin
  if new.order_id is null then
    return new;
  end if;

  select * into ord from public.orders o where o.id = new.order_id;

  if ord.id is null then
    raise exception 'No such order' using errcode = 'foreign_key_violation';
  end if;

  if ord.status <> 'completed' then
    raise exception 'A review requires a completed order'
      using errcode = 'check_violation';
  end if;

  if new.reviewer_id not in (ord.buyer_id, ord.seller_id)
     or new.reviewee_id not in (ord.buyer_id, ord.seller_id) then
    raise exception 'Reviewer and reviewee must be the two parties to the order'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

revoke execute on function public.enforce_review_eligibility() from public, anon, authenticated;

-- Clients read reviews; they no longer write them directly. A direct INSERT
-- with a conversation_id would skip every check below.
drop policy if exists "a party to a completed order writes one review" on public.reviews;
revoke all on public.reviews from anon, public, authenticated;
grant select on public.reviews to authenticated;

-- ===========================================================================
-- 2. submit_sale_rating
-- ===========================================================================

create or replace function public.submit_sale_rating(p_conversation_id uuid, p_rating smallint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller     uuid := (select auth.uid());
  conv       public.conversations%rowtype;
  lst_status public.listing_status;
begin
  select * into conv from public.conversations c where c.id = p_conversation_id;

  if conv.id is null or caller is null or caller not in (conv.buyer_id, conv.seller_id) then
    raise exception 'Not a party to this conversation'
      using errcode = 'insufficient_privilege';
  end if;

  if not public.is_account_active(caller) then
    raise exception 'This account is no longer active'
      using errcode = 'insufficient_privilege', hint = 'account_inactive';
  end if;

  select l.status into lst_status from public.listings l where l.id = conv.listing_id;

  if conv.seller_sold_at is null or conv.buyer_received_at is null or lst_status <> 'sold' then
    raise exception 'Only a completed sale can be rated'
      using errcode = 'check_violation', hint = 'sale_incomplete';
  end if;

  if p_rating is null or p_rating not between 1 and 5 then
    raise exception 'A rating is 1 to 5 stars'
      using errcode = 'check_violation', hint = 'rating_range';
  end if;

  perform private.hit_rate_limit('sale_rating', 20, interval '1 day');

  begin
    insert into public.reviews (conversation_id, reviewer_id, reviewee_id, rating)
    values (
      conv.id,
      caller,
      case when caller = conv.seller_id then conv.buyer_id else conv.seller_id end,
      p_rating
    );
  exception when unique_violation then
    raise exception 'You already rated this sale'
      using errcode = 'unique_violation', hint = 'already_rated';
  end;
end;
$$;

revoke execute on function public.submit_sale_rating(uuid, smallint) from anon, public;
grant  execute on function public.submit_sale_rating(uuid, smallint) to authenticated;

-- ===========================================================================
-- 3. confirm_item_handoff: the completion note asks for a rating
-- ===========================================================================

-- Same as 20261210120000; only the completion note changes.
create or replace function public.confirm_item_handoff(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller     uuid := (select auth.uid());
  conv       public.conversations%rowtype;
  lst_status public.listing_status;
  is_seller  boolean;
  recipient  uuid;
  note       text;
begin
  select * into conv from public.conversations c where c.id = p_conversation_id for update;

  if conv.id is null or caller is null or caller not in (conv.buyer_id, conv.seller_id) then
    raise exception 'Not a party to this conversation'
      using errcode = 'insufficient_privilege';
  end if;

  if conv.closed_at is not null then
    raise exception 'This conversation is closed'
      using errcode = 'check_violation', hint = 'thread_closed';
  end if;

  select l.status into lst_status from public.listings l where l.id = conv.listing_id for update;

  if lst_status = 'sold' then
    raise exception 'This item has already been sold'
      using errcode = 'check_violation', hint = 'already_sold';
  end if;

  if lst_status not in ('active', 'reserved') then
    raise exception 'This listing is no longer available'
      using errcode = 'check_violation', hint = 'listing_unavailable';
  end if;

  is_seller := caller = conv.seller_id;
  recipient := case when is_seller then conv.buyer_id else conv.seller_id end;

  -- Already confirmed: a no-op, and no second notification.
  if (is_seller and conv.seller_sold_at is not null)
     or (not is_seller and conv.buyer_received_at is not null) then
    return;
  end if;

  if is_seller then
    update public.conversations set seller_sold_at = now() where id = conv.id
    returning * into conv;
  else
    update public.conversations set buyer_received_at = now() where id = conv.id
    returning * into conv;
  end if;

  if conv.seller_sold_at is not null and conv.buyer_received_at is not null then
    -- touch_listing() stamps sold_at on the transition.
    update public.listings set status = 'sold' where id = conv.listing_id;
    note := 'confirmed too. This item is now sold. Rate them.';
  elsif is_seller then
    note := 'marked this item sold. Have you received it?';
  else
    note := 'marked this item received. Have you sold it?';
  end if;

  -- Muting means no notifications, this kind included.
  if not exists (
    select 1 from public.conversation_mutes cm
     where cm.conversation_id = conv.id and cm.user_id = recipient
  ) then
    insert into public.notifications (user_id, kind, actor_id, conversation_id, body)
    values (recipient, 'handoff_confirmed', caller, conv.id, note);
  end if;
end;
$$;

revoke execute on function public.confirm_item_handoff(uuid) from anon, public;
grant  execute on function public.confirm_item_handoff(uuid) to authenticated;
