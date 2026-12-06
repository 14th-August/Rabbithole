-- Photo and video attachments on messages.
--
-- Owns: the media columns on messages (one attachment per message), the
--   relaxed body check, the private `message-media` bucket and its RLS, and
--   media-aware previews in notify_on_message() and conversation_summaries.
-- Does not own: transcoding. Videos are stored as the device produced them,
--   capped by the bucket's size limit and the client's duration cap.

-- ---------------------------------------------------------------------------
-- messages: media columns
-- ---------------------------------------------------------------------------

-- On the row, not a side table: the open thread learns of new messages from a
-- Realtime INSERT on messages, and a side table would arrive as a second,
-- unordered event the bubble would have to wait for.
create type public.message_media_kind as enum ('image', 'video');

alter table public.messages
  add column media_path        text,
  add column media_kind        public.message_media_kind,
  add column media_width       integer check (media_width > 0),
  add column media_height      integer check (media_height > 0),
  add column media_duration_ms integer check (media_duration_ms >= 0);

-- All-or-nothing: a path without a kind can't be rendered, and a kind without
-- a path points at nothing.
alter table public.messages
  add constraint messages_media_complete check (
    (media_path is null) = (media_kind is null)
  );

-- The object must live under this message's own conversation folder.
-- Without it a sender could point a message at another thread's file -- the
-- storage SELECT policy would then let the recipient sign a URL for it only
-- if they were in that thread too, but the reference itself is the leak.
alter table public.messages
  add constraint messages_media_in_thread check (
    media_path is null or split_part(media_path, '/', 1) = conversation_id::text
  );

-- A caption is optional once there is media. Text-only messages keep the old
-- 1-2000 trimmed-length rule.
alter table public.messages drop constraint messages_body_check;
alter table public.messages
  add constraint messages_body_check check (
    char_length(body) <= 2000
    and (media_path is not null or char_length(btrim(body)) >= 1)
  );

alter table public.messages alter column body set default '';

-- ---------------------------------------------------------------------------
-- message-media bucket
-- ---------------------------------------------------------------------------

-- Private, unlike listing-images: a photo sent in a chat is for the two
-- people in it. Read through signed URLs.
-- 50 MiB matches the local stack's global storage cap; anything larger is
-- refused by the bucket before the client's own check matters.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'message-media',
  'message-media',
  false,
  52428800,
  array['image/jpeg', 'video/mp4', 'video/quicktime']
)
on conflict (id) do nothing;

-- Path convention: <conversation_id>/<uuid>.<ext>. The first folder segment
-- is what both policies check membership against.
create policy "participants read their conversation's media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'message-media'
    and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[1]
         and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
  );

-- Upload also requires an open thread. A block sets closed_at through
-- apply_block(), so this covers blocks too without calling
-- is_blocked_between(), which authenticated cannot execute.
create policy "participants upload into an open conversation"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'message-media'
    and exists (
      select 1 from public.conversations c
       where c.id::text = (storage.foldername(name))[1]
         and (select auth.uid()) in (c.buyer_id, c.seller_id)
         and c.closed_at is null
    )
  );

-- Only so a send can clean up after itself: the upload succeeded but the
-- message insert was refused (the thread closed in between). Objects are
-- write-once, so there is no UPDATE policy.
create policy "uploaders remove their own media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'message-media'
    and owner_id = (select auth.uid())::text
  );

-- ---------------------------------------------------------------------------
-- notify_on_message: media previews
-- ---------------------------------------------------------------------------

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

  insert into public.notifications (user_id, kind, actor_id, conversation_id, body)
  values (new.recipient_id, 'message', new.sender_id, new.conversation_id, preview);

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- conversation_summaries: media kind in last_message
-- ---------------------------------------------------------------------------

-- Unchanged from 20261205120000 except last_message gains media_kind, so the
-- inbox can say "Photo" for a message with no caption.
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
      'media_kind', m.media_kind,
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
where not exists (
  select 1 from public.blocks b
   where b.blocker_id = (select auth.uid())
     and b.blocked_id = op.id
);
