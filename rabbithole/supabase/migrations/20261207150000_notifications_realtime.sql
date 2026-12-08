-- Notifications on Realtime, for the bell's unread badge.
--
-- Owns: adding public.notifications to the supabase_realtime publication.
-- Safe because Realtime's postgres_changes applies the table's RLS per
-- subscriber, and notifications' only SELECT policy is "your own rows".

alter publication supabase_realtime add table public.notifications;
