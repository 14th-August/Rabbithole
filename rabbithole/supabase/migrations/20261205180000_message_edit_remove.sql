-- Edit and remove your own messages, within 15 minutes; chat media is photos only.
--
-- Owns:
--   * messages.edited_at / deleted_at, and the relaxed body check a removed
--     message needs
--   * private.message_archive -- the original of every edit and removal, for
--     moderation; no client can read it
--   * notifications.message_id, so an edit or removal updates its preview
--   * edit_message() / remove_message()
--   * the media read policy refusing removed photos
--   * conversation_summaries.last_message gaining deleted_at
--   * message-media accepting image/jpeg only (videos paused, not dropped)
-- Removal is soft: the row stays, with an empty body. media_path stays too, so
-- the "unsent media" delete policy still stops the sender deleting the file.

alter table public.messages
  add column edited_at  timestamptz,
  add column deleted_at timestamptz;

alter table public.messages drop constraint messages_body_check;
alter table public.messages
  add constraint messages_body_check check (
    char_length(body) <= 2000
    and (deleted_at is not null or media_path is not null or char_length(btrim(body)) >= 1)
  );

-- ---------------------------------------------------------------------------
-- private.message_archive
-- ---------------------------------------------------------------------------

-- No FK on message_id: an archive row must outlive whatever it describes.
create table private.message_archive (
  id              uuid primary key default gen_random_uuid(),
  message_id      uuid not null,
  conversation_id uuid not null,
  sender_id       uuid not null,
  body            text not null,
  media_path      text,
  action          text not null check (action in ('edited', 'removed')),
  archived_at     timestamptz not null default now()
);

create index message_archive_message_idx on private.message_archive (message_id);

-- ---------------------------------------------------------------------------
-- notifications.message_id
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column message_id uuid references public.messages (id) on delete set null;

-- Same as 20261205130000, plus message_id.
create or replace function public.notify_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  preview text;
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

  -- A caption wins; a bare attachment says what it is.
  preview := case
    when btrim(new.body) <> '' then left(new.body, 200)
    when new.media_kind = 'video' then 'Sent a video'
    when new.media_kind = 'image' then 'Sent a photo'
    else ''
  end;

  insert into public.notifications (user_id, kind, actor_id, conversation_id, message_id, body)
  values (new.recipient_id, 'message', new.sender_id, new.conversation_id, new.id, preview);

  return null;
end;
$$;

revoke execute on function public.notify_on_message() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- edit_message / remove_message
-- ---------------------------------------------------------------------------

-- Refusals carry a HINT the client maps to a sentence (queries/messages.ts).
create or replace function public.edit_message(p_message_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  edit_window constant interval := interval '15 minutes';
  caller uuid := (select auth.uid());
  msg    public.messages%rowtype;
  trimmed text := btrim(coalesce(p_body, ''));
begin
  select * into msg from public.messages m where m.id = p_message_id for update;

  if msg.id is null or caller is null or msg.sender_id <> caller then
    raise exception 'Only the sender can edit a message'
      using errcode = 'insufficient_privilege', hint = 'not_yours';
  end if;
  if msg.deleted_at is not null then
    raise exception 'This message was removed' using errcode = 'check_violation', hint = 'removed';
  end if;
  if msg.media_path is not null then
    raise exception 'Photos cannot be edited' using errcode = 'check_violation', hint = 'not_editable';
  end if;
  if msg.created_at < now() - edit_window then
    raise exception 'Too late to edit' using errcode = 'check_violation', hint = 'too_late';
  end if;
  if exists (
    select 1 from public.conversations c where c.id = msg.conversation_id and c.closed_at is not null
  ) then
    raise exception 'This conversation is closed' using errcode = 'check_violation', hint = 'thread_closed';
  end if;
  if char_length(trimmed) not between 1 and 2000 then
    raise exception 'A message needs 1-2000 characters' using errcode = 'check_violation', hint = 'invalid_body';
  end if;

  insert into private.message_archive (message_id, conversation_id, sender_id, body, media_path, action)
  values (msg.id, msg.conversation_id, msg.sender_id, msg.body, msg.media_path, 'edited');

  update public.messages set body = trimmed, edited_at = now() where id = msg.id;

  update public.notifications set body = left(trimmed, 200) where message_id = msg.id;
end;
$$;

create or replace function public.remove_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  edit_window constant interval := interval '15 minutes';
  caller uuid := (select auth.uid());
  msg    public.messages%rowtype;
begin
  select * into msg from public.messages m where m.id = p_message_id for update;

  if msg.id is null or caller is null or msg.sender_id <> caller then
    raise exception 'Only the sender can remove a message'
      using errcode = 'insufficient_privilege', hint = 'not_yours';
  end if;
  if msg.deleted_at is not null then
    raise exception 'This message was already removed' using errcode = 'check_violation', hint = 'removed';
  end if;
  if msg.created_at < now() - edit_window then
    raise exception 'Too late to remove' using errcode = 'check_violation', hint = 'too_late';
  end if;
  if exists (
    select 1 from public.conversations c where c.id = msg.conversation_id and c.closed_at is not null
  ) then
    raise exception 'This conversation is closed' using errcode = 'check_violation', hint = 'thread_closed';
  end if;

  insert into private.message_archive (message_id, conversation_id, sender_id, body, media_path, action)
  values (msg.id, msg.conversation_id, msg.sender_id, msg.body, msg.media_path, 'removed');

  update public.messages set body = '', deleted_at = now() where id = msg.id;

  update public.notifications set body = 'Message removed' where message_id = msg.id;
end;
$$;

revoke execute on function public.edit_message(uuid, text) from anon, public;
grant  execute on function public.edit_message(uuid, text) to authenticated;
revoke execute on function public.remove_message(uuid) from anon, public;
grant  execute on function public.remove_message(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- A removed photo can't be read by anyone
-- ---------------------------------------------------------------------------

drop policy "participants read their conversation's media" on storage.objects;

create policy "participants read their conversation's media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'message-media'
    and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[1]
         and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
    and not exists (
      select 1 from public.messages m
       where m.media_path = storage.objects.name
         and m.deleted_at is not null
    )
  );

-- ---------------------------------------------------------------------------
-- Photos only, for now
-- ---------------------------------------------------------------------------

-- Re-add 'video/mp4', 'video/quicktime' to bring videos back.
update storage.buckets
   set allowed_mime_types = array['image/jpeg']
 where id = 'message-media';

-- ---------------------------------------------------------------------------
-- conversation_summaries: last_message gains deleted_at
-- ---------------------------------------------------------------------------

-- Same as 20261205170100 otherwise.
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
      'deleted_at', m.deleted_at,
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
