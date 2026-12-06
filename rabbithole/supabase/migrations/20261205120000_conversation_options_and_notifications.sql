-- Conversation options and the notifications prototype.
--
-- Owns: conversation_mutes, notifications (+ its kind enum), the two triggers
--   that write notifications, report_and_block(), mark_notifications_read(),
--   and a replaced conversation_summaries (hides threads the viewer blocked,
--   adds is_muted).
-- Does not own: push delivery. Rows land here; nothing sends them to a device
--   yet -- user_devices stays unread until that exists.

-- ---------------------------------------------------------------------------
-- conversation_mutes
-- ---------------------------------------------------------------------------

-- Per person, not per conversation: muting is one participant's preference,
-- and the other party must not be able to tell it happened.
create table public.conversation_mutes (
  user_id         uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  created_at      timestamptz not null default now(),

  primary key (user_id, conversation_id)
);

alter table public.conversation_mutes enable row level security;

create policy "a user reads only their own mutes"
  on public.conversation_mutes for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "a participant mutes as themselves"
  on public.conversation_mutes for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
       where c.id = conversation_id
         and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
  );

create policy "a user unmutes only their own mutes"
  on public.conversation_mutes for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.conversation_mutes from anon, public;
grant select, insert, delete on public.conversation_mutes to authenticated;

-- ---------------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------------

create type public.notification_kind as enum ('message', 'user_blocked');

create table public.notifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  kind            public.notification_kind not null,

  -- Who caused it: the sender of a message, the person blocked.
  actor_id        uuid references public.profiles (id) on delete set null,

  -- Where a tap goes. Null for a block notice, and nulled if the thread is
  -- later removed with its listing.
  conversation_id uuid references public.conversations (id) on delete set null,

  -- A copy, not a reference: the preview must survive the message changing.
  body            text not null default '' check (char_length(body) <= 200),

  read_at         timestamptz,
  created_at      timestamptz not null default now()
);

create index notifications_user_recent_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

-- Read-only to clients. Rows are written by the triggers below; read_at is
-- written by mark_notifications_read(). Same posture as messages.read_at.
create policy "a user reads only their own notifications"
  on public.notifications for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.notifications from anon, public;
grant select on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- notify_on_message
-- ---------------------------------------------------------------------------

-- SECURITY DEFINER because the sender inserts the message and has no right to
-- write a row into the recipient's notifications. No block check here:
-- enforce_message_allowed() already refuses a message across a block, so a
-- row that reaches this trigger is one the recipient may see.
create or replace function public.notify_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.conversation_mutes cm
     where cm.user_id = new.recipient_id
       and cm.conversation_id = new.conversation_id
  ) then
    return null;
  end if;

  if not exists (
    select 1 from public.profiles p
     where p.id = new.recipient_id
       and p.notify_messages
  ) then
    return null;
  end if;

  insert into public.notifications (user_id, kind, actor_id, conversation_id, body)
  values (new.recipient_id, 'message', new.sender_id, new.conversation_id, left(new.body, 200));

  return null;
end;
$$;

-- AFTER, so set_message_recipient() (a BEFORE trigger) has filled
-- recipient_id by the time this reads it.
create trigger messages_notify
  after insert on public.messages
  for each row execute function public.notify_on_message();

-- ---------------------------------------------------------------------------
-- notify_on_block
-- ---------------------------------------------------------------------------

-- The blocker's confirmation. The blocked person is never told -- the blocks
-- policy exists so a block cannot be detected.
create or replace function public.notify_on_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, kind, actor_id)
  values (new.blocker_id, 'user_blocked', new.blocked_id);

  return null;
end;
$$;

create trigger blocks_notify
  after insert on public.blocks
  for each row execute function public.notify_on_block();

-- ---------------------------------------------------------------------------
-- report_and_block
-- ---------------------------------------------------------------------------

-- One transaction, so a report never lands without its block or the reverse.
-- Reporting someone already blocked still files the report; the block insert
-- is then a no-op and no second notification is written.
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

  insert into private.reports (reporter_id, reported_user_id, reason, details)
  values (caller, p_user_id, p_reason, p_details);

  insert into public.blocks (blocker_id, blocked_id)
  values (caller, p_user_id)
  on conflict do nothing;
end;
$$;

revoke execute on function public.report_and_block(uuid, public.report_reason, text) from anon, public;
grant  execute on function public.report_and_block(uuid, public.report_reason, text) to authenticated;

-- ---------------------------------------------------------------------------
-- mark_notifications_read
-- ---------------------------------------------------------------------------

-- Scoped to auth.uid() in the WHERE, which is the whole of its access check.
create or replace function public.mark_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer;
begin
  update public.notifications n
     set read_at = now()
   where n.user_id = (select auth.uid())
     and n.read_at is null;

  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke execute on function public.mark_notifications_read() from anon, public;
grant  execute on function public.mark_notifications_read() to authenticated;

-- ---------------------------------------------------------------------------
-- conversation_summaries, replaced
-- ---------------------------------------------------------------------------

-- Same columns in the same order (CREATE OR REPLACE VIEW only allows
-- appending), plus is_muted at the end and a filter. security_invoker stays
-- on -- see the original migration for why it is load-bearing.
create or replace view public.conversation_summaries
with (security_invoker = on)
as
select
  c.id,
  c.listing_id,
  c.buyer_id,
  c.seller_id,
  c.last_message_at,
  c.closed_at,
  c.created_at,

  jsonb_build_object(
    'id',           op.id,
    'username',     op.username,
    'avatar_path',  op.avatar_path,
    'rating_avg',   op.rating_avg,
    'rating_count', op.rating_count
  ) as other_party,

  l.title as listing_title,

  (
    select jsonb_build_object(
      'id',         m.id,
      'sender_id',  m.sender_id,
      'body',       m.body,
      'created_at', m.created_at
    )
      from public.messages m
     where m.conversation_id = c.id
     order by m.created_at desc
     limit 1
  ) as last_message,

  exists (
    select 1
      from public.messages m
     where m.conversation_id = c.id
       and m.sender_id <> (select auth.uid())
       and m.read_at is null
  ) as has_unread,

  -- Per-viewer, same as has_unread.
  exists (
    select 1
      from public.conversation_mutes cm
     where cm.conversation_id = c.id
       and cm.user_id = (select auth.uid())
  ) as is_muted

from public.conversations c
join public.listings l on l.id = c.listing_id
join public.profiles op
  on op.id = case when c.buyer_id = (select auth.uid()) then c.seller_id else c.buyer_id end
-- A thread with someone the viewer blocked disappears for the viewer only.
-- The blocker can read their own block rows under RLS, so a plain subquery is
-- enough here; the blocked party still sees a closed thread.
where not exists (
  select 1 from public.blocks b
   where b.blocker_id = (select auth.uid())
     and b.blocked_id = op.id
);
