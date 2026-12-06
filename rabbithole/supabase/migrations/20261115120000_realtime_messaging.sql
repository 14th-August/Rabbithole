-- Turns on Realtime delivery for the chat feature.
--
-- Owns: which tables broadcast postgres_changes events.
-- Does not own: authorization. Realtime enforces each subscriber's existing
--   RLS policies on every table in this publication, so adding a table here
--   only ever reveals what that policy already lets the caller see.
--
-- conversations: the inbox needs to know when ANY of the caller's threads
-- changed -- a new message touches last_message_at (via the existing
-- touch_conversation() trigger), a block touches closed_at (via
-- apply_block()). messages: the open thread needs INSERT (a new message)
-- and UPDATE (read_at flipping via mark_conversation_read(), which drives
-- the "Seen" indicator).
--
-- No REPLICA IDENTITY change: both tables already default to
-- REPLICA IDENTITY DEFAULT (their uuid primary key), which is enough because
-- nothing here reads payload.old -- that only matters for diffing a changed
-- value or decoding a DELETE, and neither happens in this feature.

-- Guarded: hosted already had both tables added to this publication by hand,
-- outside any migration, before this file existed. A bare ALTER PUBLICATION
-- ... ADD TABLE errors if the table is already a member, so this checks first
-- rather than assuming a clean environment.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations'
  ) then
    alter publication supabase_realtime add table public.conversations;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
