-- Indexes the 2026-12-10 performance review found missing. Nothing errors
-- without them; each lookup below just scans its whole table, and gets slower
-- as messages and notifications grow.
--
-- Owns:
--   * notifications(message_id): the FK is ON DELETE SET NULL, so every message
--     delete (including remove_listing's cascade) and every edit_message /
--     remove_message UPDATE looks notifications up by it.
--   * notifications(conversation_id): the same SET NULL FK, and
--     undo_item_handoff filters on it.
--   * messages(media_path), partial: the message-media storage policies ask
--     "is this object some message's media?" for every object in every signed
--     URL batch. Most messages have no media, hence the WHERE.
-- Indexes carry no grants.

create index if not exists notifications_message_idx
  on public.notifications (message_id)
  where message_id is not null;

create index if not exists notifications_conversation_idx
  on public.notifications (conversation_id)
  where conversation_id is not null;

create index if not exists messages_media_path_idx
  on public.messages (media_path)
  where media_path is not null;
