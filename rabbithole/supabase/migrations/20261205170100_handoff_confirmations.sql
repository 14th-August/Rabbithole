-- Handoff confirmation -- "Have you sold / received this item?" in a thread.
--
-- Owns: conversations.seller_sold_at / buyer_received_at, the
--   confirm_item_handoff() RPC that writes them, and conversation_summaries
--   exposing them with the listing's status.
-- Why on the conversation, not orders: confirm_handoff() needs an accepted
--   order, and the app has no order flow. Same two-sided rule, though: the
--   listing is sold only once both sides confirm.

alter table public.conversations
  add column seller_sold_at    timestamptz,
  add column buyer_received_at timestamptz;

-- ---------------------------------------------------------------------------
-- confirm_item_handoff
-- ---------------------------------------------------------------------------

-- Refusals carry a HINT the client maps to a sentence (confirmItemHandoff).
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

    update public.profiles
       set completed_sales = completed_sales + 1
     where id = conv.seller_id;

    note := 'confirmed too. This item is now sold.';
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

-- ---------------------------------------------------------------------------
-- conversation_summaries: + seller_sold_at, buyer_received_at, listing_status
-- ---------------------------------------------------------------------------

-- Same definition as 20261205130000, with the three columns appended
-- (create or replace view can only add columns at the end).
create or replace view public.conversation_summaries
with (security_invoker = on) as
select
  c.id,
  c.listing_id,
  c.buyer_id,
  c.seller_id,
  c.last_message_at,
  c.closed_at,
  c.created_at,
  jsonb_build_object(
    'id', op.id,
    'username', op.username,
    'avatar_path', op.avatar_path,
    'rating_avg', op.rating_avg,
    'rating_count', op.rating_count
  ) as other_party,
  l.title as listing_title,
  (
    select jsonb_build_object(
      'id', m.id,
      'sender_id', m.sender_id,
      'body', m.body,
      'media_kind', m.media_kind,
      'created_at', m.created_at
    )
      from public.messages m
     where m.conversation_id = c.id
     order by m.created_at desc
     limit 1
  ) as last_message,
  exists (
    select 1 from public.messages m
     where m.conversation_id = c.id
       and m.sender_id <> (select auth.uid())
       and m.read_at is null
  ) as has_unread,
  exists (
    select 1 from public.conversation_mutes cm
     where cm.conversation_id = c.id
       and cm.user_id = (select auth.uid())
  ) as is_muted,
  c.seller_sold_at,
  c.buyer_received_at,
  l.status as listing_status
from public.conversations c
join public.listings l on l.id = c.listing_id
join public.profiles op on op.id = case
  when c.buyer_id = (select auth.uid()) then c.seller_id
  else c.buyer_id
end
where not exists (
  select 1 from public.blocks b
   where b.blocker_id = (select auth.uid())
     and b.blocked_id = op.id
);
