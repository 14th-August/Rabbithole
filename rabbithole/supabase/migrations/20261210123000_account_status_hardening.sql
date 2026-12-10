-- Make an account's status real, and stop clients setting arbitrary listing
-- statuses. Follows the 2026-12-10 audit of 20261210120000.
--
-- Owns:
--   1. A listing-status guard: a client may publish a draft and move between
--      active and reserved, nothing else. Removed, expired and sold are set
--      only by the server's own functions (remove_listing, the expiry job,
--      confirm_item_handoff), which run as their owner, not as the client.
--   2. A non-active account (deleted, suspended, banned) can no longer act:
--      edit its profile or listings, edit or remove messages, confirm a
--      handoff, register a device, upload, or save; and nobody can message it.
--      Reports and blocks stay open -- they protect people, they don't act.
--   3. delete_my_account bans the sign-in and retires the username for a
--      year, so nobody can take a known seller's name to pose as them.
--   4. Grant tidying: views SELECT-only including MAINTAIN, and my_profile a
--      security_barrier view.

-- ===========================================================================
-- 1. Listing status transitions
-- ===========================================================================

-- Runs as the caller's role for a direct client UPDATE, and as the function
-- owner inside a SECURITY DEFINER RPC -- current_user is what tells the two
-- apart. auth.uid() can't: it is set in both.
create or replace function private.guard_listing_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status
     and current_user in ('authenticated', 'anon')
     and not (
          (old.status = 'draft'    and new.status = 'active')
       or (old.status = 'active'   and new.status = 'reserved')
       or (old.status = 'reserved' and new.status = 'active')
     ) then
    raise exception 'A listing can''t be moved from % to % directly', old.status, new.status
      using errcode = 'insufficient_privilege', hint = 'status_transition';
  end if;

  return new;
end;
$$;

revoke execute on function private.guard_listing_status() from public, anon, authenticated;

-- "a1": after the a0 rate-limit triggers, before the touch/validate ones.
create trigger a1_guard_status
  before update of status on public.listings
  for each row execute function private.guard_listing_status();

-- ===========================================================================
-- 2. A non-active account can't act
-- ===========================================================================

-- The signed-in caller, if any, must be active. Runs on writes the caller
-- makes about their own things; a NULL uid (seed, dashboard, jobs) passes.
create or replace function private.require_active_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null or public.is_account_active(caller) then
    return coalesce(new, old);
  end if;

  -- delete_my_account takes the account's own listings down after marking it
  -- deleted; that one transition has to stay possible.
  -- Nested, not one AND: PL/pgSQL may resolve new.status before the table
  -- test short-circuits, and the other tables have no such column.
  if tg_table_name = 'listings' and tg_op = 'UPDATE' then
    if new.status = 'removed' then
      return new;
    end if;
  end if;

  raise exception 'This account is no longer active'
    using errcode = 'insufficient_privilege', hint = 'account_inactive';
end;
$$;

revoke execute on function private.require_active_actor() from public, anon, authenticated;

-- Profile edits (username, bio, avatar, settings, last-active pings).
create trigger a1_require_active
  before update on public.profiles
  for each row execute function private.require_active_actor();

-- Listing edits, publishing and renewals (renew_listing runs as owner, so a
-- policy alone would miss it).
create trigger a1_require_active
  before update on public.listings
  for each row execute function private.require_active_actor();

-- edit_message / remove_message. Only the sender's own changes: read receipts
-- (mark_conversation_read, by the recipient) are not acting as the sender.
create or replace function private.require_active_sender()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is not null and caller = old.sender_id and not public.is_account_active(caller) then
    raise exception 'This account is no longer active'
      using errcode = 'insufficient_privilege', hint = 'account_inactive';
  end if;
  return new;
end;
$$;

revoke execute on function private.require_active_sender() from public, anon, authenticated;

create trigger a1_require_active
  before update on public.messages
  for each row execute function private.require_active_sender();

-- confirm_item_handoff (and its undo).
create trigger a1_require_active_handoff
  before update of seller_sold_at, buyer_received_at on public.conversations
  for each row execute function private.require_active_actor();

-- register_device.
create trigger a1_require_active
  before insert on public.user_devices
  for each row execute function private.require_active_actor();

-- Saving a listing.
create trigger a1_require_active
  before insert on public.saved_listings
  for each row execute function private.require_active_actor();

-- Nobody can message, or open a thread to, an account that isn't active.
create or replace function private.require_active_counterpart()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  other uuid;
begin
  if tg_table_name = 'messages' then
    select case when c.buyer_id = new.sender_id then c.seller_id else c.buyer_id end
      into other
      from public.conversations c
     where c.id = new.conversation_id;
  else
    other := new.seller_id;
  end if;

  if other is not null and not public.is_account_active(other) then
    raise exception 'This account is no longer active'
      using errcode = 'check_violation', hint = 'counterpart_inactive';
  end if;
  return new;
end;
$$;

revoke execute on function private.require_active_counterpart() from public, anon, authenticated;

create trigger a1_require_active_counterpart
  before insert on public.messages
  for each row execute function private.require_active_counterpart();

create trigger a1_require_active_counterpart
  before insert on public.conversations
  for each row execute function private.require_active_counterpart();

-- Storage: uploads and overwrites need an active account too.
drop policy if exists "a user writes only into their own folder" on storage.objects;
create policy "a user writes only into their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('listing-images', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_account_active((select auth.uid()))
  );

drop policy if exists "a user updates only their own objects" on storage.objects;
create policy "a user updates only their own objects"
  on storage.objects for update to authenticated
  using (
    bucket_id in ('listing-images', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id in ('listing-images', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_account_active((select auth.uid()))
  );

-- ===========================================================================
-- 3. Retired usernames, and delete_my_account banning the sign-in
-- ===========================================================================

create table private.retired_usernames (
  username   extensions.citext primary key,
  user_id    uuid not null,
  retired_at timestamptz not null default now()
);

-- How long a deleted account's name stays out of reach.
create or replace function private.is_username_retired(p_username extensions.citext)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.retired_usernames r
     where r.username OPERATOR(extensions.=) p_username
       and r.retired_at > now() - interval '365 days'
  );
$$;

revoke execute on function private.is_username_retired(extensions.citext) from public, anon, authenticated;

-- Same as before, plus the retired check.
create or replace function public.is_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- OPERATOR(extensions.=): with search_path '' a bare `=` on citext falls
  -- back to case-sensitive text equality. See 20261004090100.
  select p_username ~ '^[A-Za-z0-9_]{3,30}$'
     and not exists (
       select 1 from public.profiles p
        where p.username OPERATOR(extensions.=) p_username::extensions.citext
     )
     and not private.is_username_retired(p_username::extensions.citext);
$$;

revoke execute on function public.is_username_available(text) from public;
grant  execute on function public.is_username_available(text) to anon, authenticated;

-- A rename (or a signup) to a retired name is refused at the row, not just
-- by the availability check a client could skip.
create or replace function private.refuse_retired_username()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' or new.username is distinct from old.username)
     and private.is_username_retired(new.username) then
    raise exception 'The username % is not available', new.username
      using errcode = 'unique_violation', hint = 'username_taken';
  end if;
  return new;
end;
$$;

revoke execute on function private.refuse_retired_username() from public, anon, authenticated;

create trigger a1_refuse_retired_username
  before insert or update of username on public.profiles
  for each row execute function private.refuse_retired_username();

-- Same as 20261210120000, plus: retire the name, ban the sign-in, end the
-- sessions. The avatar file is removed by the client first (storage objects
-- can only be deleted through the Storage API); see src/app/profile.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller   uuid := (select auth.uid());
  old_name extensions.citext;
begin
  if caller is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;

  select p.username into old_name from public.profiles p where p.id = caller;

  insert into private.retired_usernames (username, user_id)
  values (old_name, caller)
  on conflict (username) do update set user_id = excluded.user_id, retired_at = now();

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

  delete from public.saved_listings where user_id = caller;
  delete from public.user_devices   where user_id = caller;

  -- Ban the sign-in and end every session. Guarded: if a platform ever stops
  -- this role writing to auth, the account is still inert through the
  -- is_account_active checks above, and the client signs itself out.
  begin
    update auth.users set banned_until = 'infinity' where id = caller;
    delete from auth.sessions where user_id = caller;
  exception when insufficient_privilege then
    raise warning 'delete_my_account: could not ban auth user %', caller;
  end;
end;
$$;

revoke execute on function public.delete_my_account() from anon, public;
grant  execute on function public.delete_my_account() to authenticated;

-- ===========================================================================
-- 4. Grant tidying
-- ===========================================================================

-- The earlier revoke named privileges one by one and missed MAINTAIN.
revoke all on public.listing_summaries, public.listing_detail, public.conversation_summaries
  from anon, public, authenticated;
grant select on public.listing_summaries, public.listing_detail, public.conversation_summaries
  to authenticated;

-- A definer view filtered to the caller's row: without a barrier a leaky
-- function in a client filter could, in principle, see other rows first.
alter view public.my_profile set (security_barrier = true);
