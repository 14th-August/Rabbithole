-- Blocking clears the blocker's message notifications from the blocked user.
--
-- Owns: notify_on_block(), now deleting before it inserts, plus a one-time
--   backfill for blocks made before this migration.
-- Why: conversation_summaries hides a blocked thread, but an old `message`
--   notification still pushed straight into it. In the trigger rather than
--   report_and_block(), because clients can also insert a blocks row directly.

create or replace function public.notify_on_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications
   where user_id = new.blocker_id
     and actor_id = new.blocked_id
     and kind = 'message';

  insert into public.notifications (user_id, kind, actor_id)
  values (new.blocker_id, 'user_blocked', new.blocked_id);

  return null;
end;
$$;

-- create or replace keeps grants; repeated so this file stands on its own.
revoke execute on function public.notify_on_block() from public, anon, authenticated;

delete from public.notifications n
 using public.blocks b
 where n.kind = 'message'
   and n.user_id = b.blocker_id
   and n.actor_id = b.blocked_id;
