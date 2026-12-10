-- Trim profiles to what the app shows, drop follows, and close a view hole.
--
-- Owns:
--   1. Read-only views. public_profiles and my_profile are definer views over
--      one table, so Postgres made them auto-updatable, and Supabase's default
--      grants let `authenticated` write through them as the view owner --
--      past RLS and the column grants: anyone could rewrite anyone's profile,
--      or forge their own rating and status. Every public view is now
--      SELECT-only.
--   2. Dropping profiles.completed_sales, response_rate,
--      median_response_minutes (unused stats), viu_verified_at (every account
--      is a confirmed @my.viu.ca one) and allow_follows, plus public.follows.
--      Every function that wrote or read them is rewritten or dropped first:
--      plpgsql bodies are not dependency-tracked, so they would otherwise
--      apply cleanly and fail at runtime.
--   3. delete_my_account() without follows.

-- ===========================================================================
-- 1. Functions that touch the dropped columns or table
-- ===========================================================================

-- Only ever stamped viu_verified_at on email confirmation.
drop trigger if exists on_auth_user_email_confirmed on auth.users;
drop function if exists public.handle_email_confirmed();

-- Maintained response_rate / median_response_minutes on every message insert.
drop trigger if exists messages_refresh_response_metrics on public.messages;
drop function if exists public.refresh_response_metrics();

-- Its trigger lives on follows and goes with the table below.
drop trigger if exists follows_enforce_allowed on public.follows;
drop function if exists public.enforce_follow_allowed();

-- Same as 20261205170100, without the completed_sales increment.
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

-- Same as 20261003090000 (the orders flow), without the completed_sales increment.
create or replace function public.confirm_handoff(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  ord    public.orders%rowtype;
begin
  select * into ord from public.orders o where o.id = p_order_id for update;

  if ord.id is null then
    raise exception 'No such order' using errcode = 'no_data_found';
  end if;

  if caller not in (ord.buyer_id, ord.seller_id) then
    raise exception 'Not a party to this order'
      using errcode = 'insufficient_privilege';
  end if;

  if ord.status <> 'accepted' then
    raise exception 'Only an accepted order can be handed over'
      using errcode = 'check_violation';
  end if;

  if caller = ord.buyer_id then
    update public.orders
       set buyer_confirmed_at = coalesce(buyer_confirmed_at, now())
     where id = p_order_id;
  else
    update public.orders
       set seller_confirmed_at = coalesce(seller_confirmed_at, now())
     where id = p_order_id;
  end if;

  select * into ord from public.orders o where o.id = p_order_id;

  if ord.buyer_confirmed_at is null or ord.seller_confirmed_at is null then
    return;
  end if;

  update public.orders
     set status = 'completed', completed_at = now()
   where id = p_order_id;

  -- touch_listing() stamps sold_at on the transition, so it is not set here.
  update public.listings
     set status = 'sold'
   where id = ord.listing_id;
end;
$$;

revoke execute on function public.confirm_handoff(uuid) from anon, public;
grant  execute on function public.confirm_handoff(uuid) to authenticated;

-- Same as 20260918132150, without the follows cleanup.
create or replace function public.apply_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations c
     set closed_at = now()
   where c.closed_at is null
     and ((c.buyer_id = new.blocker_id and c.seller_id = new.blocked_id)
       or (c.buyer_id = new.blocked_id and c.seller_id = new.blocker_id));

  return null;
end;
$$;

revoke execute on function public.apply_block() from public, anon, authenticated;

-- A soft delete: the profile is anonymised and marked deleted, live listings
-- come down, and messages, reviews and reports stay for the people and the
-- moderation they belong to. Same as 20261003090000 without follows.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;

  update public.profiles
     set username         = left('deleted_' || replace(gen_random_uuid()::text, '-', ''), 20),
         bio              = null,
         avatar_path      = null,
         campus           = null,
         last_active_at   = null,
         show_last_active = false,
         status           = 'deleted'
   where id = caller;

  -- `removed` rather than deleted, so a completed order or a reported thread
  -- still points at a readable listing.
  update public.listings
     set status = 'removed'
   where seller_id = caller
     and status in ('draft', 'active', 'reserved');

  update public.orders
     set status = 'cancelled', cancelled_at = now()
   where (buyer_id = caller or seller_id = caller)
     and status in ('requested', 'accepted');

  -- Personal, and of no value to anyone else once the account is gone.
  delete from public.saved_listings where user_id = caller;
  delete from public.user_devices   where user_id = caller;
end;
$$;

revoke execute on function public.delete_my_account() from anon, public;
grant  execute on function public.delete_my_account() to authenticated;

-- ===========================================================================
-- 2. Views, rebuilt without the columns and read-only
-- ===========================================================================

drop view if exists public.public_profiles;
drop view if exists public.my_profile;

-- Same as 20260918132203 without the dropped columns. A definer view on
-- purpose: it is what hides last_active_at when show_last_active is off.
create view public.public_profiles as
select
  p.id,
  p.username,
  p.bio,
  p.campus,
  p.avatar_path,
  case when p.show_last_active then p.last_active_at else null end as last_active_at,
  p.rating_avg,
  p.rating_count,
  p.status,
  p.created_at
from public.profiles p;

comment on view public.public_profiles is
  'Anyone''s public fields. SELECT only: as a definer view over one table it is auto-updatable, so a write grant would write past RLS.';

create view public.my_profile as
select
  p.id,
  p.username,
  p.bio,
  p.campus,
  p.avatar_path,
  p.last_active_at,
  p.show_last_active,
  p.notify_messages,
  p.notify_orders,
  p.notify_new_listings,
  p.notify_listing_expiry,
  p.rating_avg,
  p.rating_count,
  p.status,
  p.created_at,
  p.updated_at
from public.profiles p
where p.id = (select auth.uid());

comment on view public.my_profile is
  'The caller''s own row. SELECT only, for the same reason as public_profiles.';

revoke all on public.public_profiles from anon, public, authenticated;
revoke all on public.my_profile      from anon, public, authenticated;
grant select on public.public_profiles to authenticated;
grant select on public.my_profile      to authenticated;

-- The three security_invoker views write as the caller, so RLS and the column
-- grants did hold -- but no client writes through a view, so none may.
revoke insert, update, delete, truncate, references, trigger
  on public.listing_summaries, public.listing_detail, public.conversation_summaries
  from anon, public, authenticated;

-- ===========================================================================
-- 3. Drops
-- ===========================================================================

-- Its policies, index and foreign keys go with it.
drop table if exists public.follows;

alter table public.profiles
  drop column if exists completed_sales,
  drop column if exists response_rate,
  drop column if exists median_response_minutes,
  drop column if exists viu_verified_at,
  drop column if exists allow_follows;
