-- Security fixes from the 2026-12-07 audit, and per-user rate limiting.
--
-- Owns:
--   1. Column-level write grants on conversations, messages and listings, so a
--      client can no longer set server-owned columns. Closes the forged sale
--      (a buyer inserting seller_sold_at, then confirming "received"), forged
--      message timestamps (beating the edit window, pinning a thread), and
--      self-bumping listings (bumped_at / expires_at).
--   2. remove_listing() preserving evidence: the threads' messages are
--      archived and reports on them are kept (re-pointed at the sender, with a
--      snapshot) before the cascade, and reported photos are never queued for
--      deletion.
--   3. private.rate_limits + private.hit_rate_limit(), wired by BEFORE triggers
--      on every guarded write -- including the writes the RPCs make, so
--      report_and_block, submit_report, edit_message and confirm_item_handoff
--      are covered without rewriting them.
--   4. Tighter bucket caps, and the last trigger function revoked.
-- Does not own: Auth limits (sign-up, OTP, email) -- those are GoTrue
--   settings, not Postgres. See SCHEMA.md.

-- ===========================================================================
-- 1. Server-owned columns are not client-writable
-- ===========================================================================

-- Supabase grants authenticated every column by default; grant back only what
-- the app's own writes send (src/lib/queries).

-- openConversation's upsert (insert ... on conflict do nothing).
revoke insert, update on public.conversations from authenticated;
grant insert (listing_id, buyer_id, seller_id) on public.conversations to authenticated;

-- sendMessage / sendMediaMessage. recipient_id is sent only to satisfy the
-- generated type; set_message_recipient() overwrites it. No client UPDATE:
-- reads, edits and removals all go through RPCs.
revoke insert, update on public.messages from authenticated;
grant insert (
  conversation_id, sender_id, recipient_id, body,
  media_path, media_kind, media_width, media_height, media_duration_ms
) on public.messages to authenticated;

-- createListing / updateListing / publish. bumped_at and expires_at move only
-- through renew_listing; sold_at only through touch_listing.
revoke insert, update on public.listings from authenticated;
grant insert (
  seller_id, category_id, default_meetup_spot_id, title, description,
  price_cents, condition, status, pickup_hint, campus, is_negotiable,
  accepts_cash, accepts_etransfer
) on public.listings to authenticated;
grant update (
  category_id, default_meetup_spot_id, title, description, price_cents,
  condition, status, pickup_hint, campus, is_negotiable, accepts_cash,
  accepts_etransfer
) on public.listings to authenticated;

-- ===========================================================================
-- 2. Removing a listing no longer erases reports or evidence
-- ===========================================================================

alter table private.message_archive drop constraint message_archive_action_check;
alter table private.message_archive
  add constraint message_archive_action_check
  check (action in ('edited', 'removed', 'listing_removed'));

-- What a report pointed at, kept when that target is deleted.
alter table private.reports add column target_snapshot jsonb;

-- Same as 20261205140000, plus the evidence steps before the delete.
create or replace function public.remove_listing(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  lst    public.listings%rowtype;
begin
  select * into lst from public.listings l where l.id = p_listing_id for update;

  if lst.id is null then
    raise exception 'No such listing' using errcode = 'no_data_found';
  end if;

  if lst.seller_id <> caller then
    raise exception 'Only the seller can remove a listing'
      using errcode = 'insufficient_privilege';
  end if;

  if lst.status not in ('draft', 'active', 'reserved') then
    raise exception 'This listing can no longer be removed'
      using errcode = 'check_violation';
  end if;

  update public.listings set status = 'removed' where id = p_listing_id;

  -- Every message in these threads, archived for moderation.
  insert into private.message_archive (message_id, conversation_id, sender_id, body, media_path, action)
  select m.id, m.conversation_id, m.sender_id, m.body, m.media_path, 'listing_removed'
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where c.listing_id = p_listing_id;

  -- Queue the threads' photos for cleanup -- except reported ones, whose
  -- files are evidence and stay.
  insert into public.message_media_cleanup (path, seller_id)
  select m.media_path, caller
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where c.listing_id = p_listing_id
     and m.media_path is not null
     and not exists (select 1 from private.reports r where r.reported_message_id = m.id)
  on conflict (path) do nothing;

  -- A report on one of these messages would cascade away with it. Re-point it
  -- at the message's sender, keeping what it was about.
  update private.reports r
     set reported_user_id    = m.sender_id,
         reported_message_id = null,
         target_snapshot     = jsonb_build_object(
           'kind', 'message',
           'message_id', m.id,
           'conversation_id', m.conversation_id,
           'body', m.body,
           'media_path', m.media_path,
           'created_at', m.created_at,
           'reason', 'listing_removed'
         )
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where c.listing_id = p_listing_id
     and r.reported_message_id = m.id;

  -- Cascades to messages.
  delete from public.conversations where listing_id = p_listing_id;
end;
$$;

revoke execute on function public.remove_listing(uuid) from anon, public;
grant  execute on function public.remove_listing(uuid) to authenticated;

-- ===========================================================================
-- 3. Rate limiting
-- ===========================================================================

-- One row per (user, action): a fixed window, upserted. Bounded by users x
-- actions, so it needs no cleanup job.
create table private.rate_limits (
  user_id      uuid not null,
  action       text not null,
  window_start timestamptz not null,
  hits         int not null,
  primary key (user_id, action)
);

-- Counts one hit for the calling user and refuses past p_max in p_window.
-- No caller (seed, dashboard, scheduled jobs) is exempt. A refusal rolls the
-- increment back with the statement, so hammering never extends the window.
-- SQLSTATE PT429 becomes HTTP 429 through PostgREST.
create or replace function private.hit_rate_limit(p_action text, p_max int, p_window interval)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  n   int;
begin
  if uid is null then
    return;
  end if;

  insert into private.rate_limits as r (user_id, action, window_start, hits)
  values (uid, p_action, now(), 1)
  on conflict (user_id, action) do update
    set hits         = case when r.window_start <= now() - p_window then 1 else r.hits + 1 end,
        window_start = case when r.window_start <= now() - p_window then now() else r.window_start end
  returning hits into n;

  if n > p_max then
    raise exception 'Rate limit exceeded for %', p_action
      using errcode = 'PT429', hint = 'rate_limited';
  end if;
end;
$$;

revoke execute on function private.hit_rate_limit(text, int, interval) from public, anon, authenticated;

-- Trigger functions. Named "a0_..." so each fires before the table's other
-- BEFORE triggers (same-timing triggers run in name order): a refused write
-- costs no lookups and fires no notify / touch / metrics work.

-- Messages: a burst and a daily ceiling; photos have their own, lower ones.
create or replace function private.rate_limit_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('message_burst', 30, interval '1 minute');
  perform private.hit_rate_limit('message_daily', 400, interval '1 day');
  if new.media_path is not null then
    perform private.hit_rate_limit('photo_burst', 10, interval '1 minute');
    perform private.hit_rate_limit('photo_daily', 100, interval '1 day');
  end if;
  return new;
end;
$$;

create trigger a0_rate_limit
  before insert on public.messages
  for each row execute function private.rate_limit_message();

-- New conversations. Reopening an existing thread ("Message seller" tapped
-- again) is an upsert that inserts nothing, so it isn't counted.
create or replace function private.rate_limit_conversation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.conversations c
     where c.listing_id = new.listing_id and c.buyer_id = new.buyer_id
  ) then
    return new;
  end if;

  perform private.hit_rate_limit('conversation_hourly', 15, interval '1 hour');
  perform private.hit_rate_limit('conversation_daily', 40, interval '1 day');
  return new;
end;
$$;

create trigger a0_rate_limit
  before insert on public.conversations
  for each row execute function private.rate_limit_conversation();

-- Handoff confirmations: only a stamp going from empty to set counts.
create or replace function private.rate_limit_handoff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (old.seller_sold_at is null and new.seller_sold_at is not null)
     or (old.buyer_received_at is null and new.buyer_received_at is not null) then
    perform private.hit_rate_limit('handoff_hourly', 10, interval '1 hour');
  end if;
  return new;
end;
$$;

create trigger a0_rate_limit_handoff
  before update of seller_sold_at, buyer_received_at on public.conversations
  for each row execute function private.rate_limit_handoff();

-- Listings: new posts, and renewals (one per listing per day).
create or replace function private.rate_limit_listing_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('listing_hourly', 10, interval '1 hour');
  perform private.hit_rate_limit('listing_daily', 30, interval '1 day');
  return new;
end;
$$;

create trigger a0_rate_limit
  before insert on public.listings
  for each row execute function private.rate_limit_listing_insert();

create or replace function private.rate_limit_listing_renew()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.bumped_at is distinct from old.bumped_at then
    perform private.hit_rate_limit('renew:' || new.id::text, 1, interval '1 day');
  end if;
  return new;
end;
$$;

create trigger a0_rate_limit_renew
  before update of bumped_at on public.listings
  for each row execute function private.rate_limit_listing_renew();

-- Reports, from either RPC.
create or replace function private.rate_limit_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('report_hourly', 5, interval '1 hour');
  perform private.hit_rate_limit('report_daily', 20, interval '1 day');
  return new;
end;
$$;

create trigger a0_rate_limit
  before insert on private.reports
  for each row execute function private.rate_limit_report();

-- Message edits (edit_message archives the old text first).
create or replace function private.rate_limit_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.action = 'edited' then
    perform private.hit_rate_limit('edit_burst', 20, interval '1 minute');
  end if;
  return new;
end;
$$;

create trigger a0_rate_limit
  before insert on private.message_archive
  for each row execute function private.rate_limit_edit();

revoke execute on function private.rate_limit_message()        from public, anon, authenticated;
revoke execute on function private.rate_limit_conversation()   from public, anon, authenticated;
revoke execute on function private.rate_limit_handoff()        from public, anon, authenticated;
revoke execute on function private.rate_limit_listing_insert() from public, anon, authenticated;
revoke execute on function private.rate_limit_listing_renew()  from public, anon, authenticated;
revoke execute on function private.rate_limit_report()         from public, anon, authenticated;
revoke execute on function private.rate_limit_edit()           from public, anon, authenticated;

-- ===========================================================================
-- 4. Buckets and the last trigger function
-- ===========================================================================

-- Chat photos are normalised JPEGs well under this; 50 MiB was the stack's
-- default and an open storage bill.
update storage.buckets set file_size_limit = 5242880 where id = 'message-media';

-- Avatars had no limits at all -- a public host for any file.
update storage.buckets
   set file_size_limit = 2097152,
       allowed_mime_types = array['image/jpeg']
 where id = 'avatars';

revoke execute on function public.set_message_recipient() from public, anon, authenticated;
