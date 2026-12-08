-- Security follow-ups from the re-audit of 20261207130000.
--
-- Owns:
--   A. Listings can't be hard-deleted by clients -- a plain DELETE skipped
--      remove_listing() and cascaded the reports away. Removal is the RPC only.
--   B. No reporting your own listing or message (it made remove_listing fail
--      for the seller, every time); remove_listing skips any such report.
--   C. report_and_block blocks first: a report refused by the rate limit no
--      longer takes the block down with it -- blocking is a safety action.
--   D. Rate limits on minting tags and on storage uploads.
--   E. anon loses the write grants it never needed on the three tables.
-- Note on 20261207130000: its comment on hit_rate_limit says no caller is
--   exempt; the code exempts a null auth.uid() (seed, dashboard, jobs). The
--   code is right.

-- A / E -------------------------------------------------------------------

revoke delete on public.listings from authenticated;
revoke insert, update, delete on public.conversations, public.messages, public.listings from anon;

-- B -----------------------------------------------------------------------

create or replace function public.submit_report(
  p_reason     public.report_reason,
  p_details    text default null,
  p_user_id    uuid default null,
  p_listing_id uuid default null,
  p_message_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'Sign in to report' using errcode = 'insufficient_privilege';
  end if;

  -- The table's CHECK enforces this too. Raising here gives the client a
  -- sentence instead of a constraint name.
  if (p_user_id is not null)::integer
   + (p_listing_id is not null)::integer
   + (p_message_id is not null)::integer <> 1 then
    raise exception 'Report exactly one user, listing, or message'
      using errcode = 'check_violation';
  end if;

  if p_listing_id is not null and exists (
    select 1 from public.listings l where l.id = p_listing_id and l.seller_id = caller
  ) then
    raise exception 'You can''t report your own listing' using errcode = 'check_violation';
  end if;

  if p_message_id is not null and exists (
    select 1 from public.messages m where m.id = p_message_id and m.sender_id = caller
  ) then
    raise exception 'You can''t report your own message' using errcode = 'check_violation';
  end if;

  insert into private.reports (
    reporter_id, reported_user_id, reported_listing_id, reported_message_id,
    reason, details
  )
  values (caller, p_user_id, p_listing_id, p_message_id, p_reason, p_details);
end;
$$;

revoke execute on function public.submit_report(public.report_reason, text, uuid, uuid, uuid) from anon, public;
grant  execute on function public.submit_report(public.report_reason, text, uuid, uuid, uuid) to authenticated;

-- Same as 20261207130000, with the self-report guard on the re-point.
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
     and r.reported_message_id = m.id
     -- A report on the reporter's own message has no one else to point at
     -- (reports_not_self); submit_report now refuses those, and any left from
     -- before simply go with the thread.
     and m.sender_id <> r.reporter_id;

  -- Cascades to messages.
  delete from public.conversations where listing_id = p_listing_id;
end;
$$;

revoke execute on function public.remove_listing(uuid) from anon, public;
grant  execute on function public.remove_listing(uuid) to authenticated;

-- C -----------------------------------------------------------------------

create or replace function public.report_and_block(
  p_user_id uuid,
  p_reason  public.report_reason,
  p_details text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'Sign in to report' using errcode = 'insufficient_privilege';
  end if;

  if p_user_id is null or p_user_id = caller then
    raise exception 'Choose someone else to report' using errcode = 'check_violation';
  end if;

  -- The block first, and never undone by the report: a person being harassed
  -- must always be able to block, even past the report rate limit.
  insert into public.blocks (blocker_id, blocked_id)
  values (caller, p_user_id)
  on conflict do nothing;

  begin
    insert into private.reports (reporter_id, reported_user_id, reason, details)
    values (caller, p_user_id, p_reason, p_details);
  exception
    when sqlstate 'PT429' then
      null;  -- Report limit reached; the block above still stands.
  end;
end;
$$;

revoke execute on function public.report_and_block(uuid, public.report_reason, text) from anon, public;
grant  execute on function public.report_and_block(uuid, public.report_reason, text) to authenticated;

-- D -----------------------------------------------------------------------

create or replace function private.rate_limit_tag()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('tag_hourly', 30, interval '1 hour');
  return new;
end;
$$;

create trigger a0_rate_limit
  before insert on public.tags
  for each row execute function private.rate_limit_tag();

-- Every bucket's uploads, one budget: a listing's 8 photos and a busy chat fit
-- well inside it.
create or replace function private.rate_limit_upload()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hit_rate_limit('upload_hourly', 60, interval '1 hour');
  perform private.hit_rate_limit('upload_daily', 300, interval '1 day');
  return new;
end;
$$;

create trigger a0_rate_limit
  before insert on storage.objects
  for each row execute function private.rate_limit_upload();

revoke execute on function private.rate_limit_tag()    from public, anon, authenticated;
revoke execute on function private.rate_limit_upload() from public, anon, authenticated;
