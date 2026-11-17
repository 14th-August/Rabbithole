-- messages.recipient_id -- denormalized so the inbox can subscribe to a
-- single, direct Realtime channel instead of inferring "a new message
-- arrived" from the conversations.last_message_at side effect.
--
-- Owns: who a message is addressed to. Does not own: conversation
--   visibility or message content -- RLS and the existing messages policies
--   are unchanged by this.
--
-- Without this column, postgres_changes has no way to filter "messages
-- addressed to me" directly: Realtime filters are single-column equality
-- only, and "the other party in this message's conversation" is a join, not
-- a column. Denormalizing the join's result onto the row at write time is
-- the standard way around that limit.

alter table public.messages
  add column recipient_id uuid references public.profiles (id);

-- Backfill the seeded rows that predate this column.
update public.messages m
   set recipient_id = case when c.buyer_id = m.sender_id then c.seller_id else c.buyer_id end
  from public.conversations c
 where c.id = m.conversation_id
   and m.recipient_id is null;

alter table public.messages
  alter column recipient_id set not null,
  add constraint messages_recipient_not_sender check (recipient_id <> sender_id);

create index messages_recipient_idx on public.messages (recipient_id, created_at);

-- ---------------------------------------------------------------------------
-- set_message_recipient -- the join, at insert time
-- ---------------------------------------------------------------------------

-- Same shape as enforce_message_allowed in the original triggers migration:
-- DEFINER, search_path pinned empty, the conversation read into a rowtype.
-- A client never supplies recipient_id (it isn't in sendMessage's insert
-- payload); this is the only writer.
create or replace function public.set_message_recipient()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  convo public.conversations%rowtype;
begin
  select * into convo
    from public.conversations c
   where c.id = new.conversation_id;

  new.recipient_id = case
    when convo.buyer_id = new.sender_id then convo.seller_id
    else convo.buyer_id
  end;

  return new;
end;
$$;

-- Fires alongside messages_enforce_allowed (also BEFORE INSERT on this
-- table) -- Postgres runs same-event BEFORE triggers in trigger-name order,
-- so "enforce_allowed" < "set_recipient" means a closed/blocked thread is
-- rejected before this ever runs. No explicit ordering needed.
create trigger messages_set_recipient
  before insert on public.messages
  for each row execute function public.set_message_recipient();
