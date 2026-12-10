-- The handoff question ("Have you sold / received this item?") waits until
-- both people in the thread have sent a message.
--
-- conversations.both_messaged_at is stamped by a trigger the moment the second
-- party sends their first message, so neither the app (which loads only a
-- thread's newest page) nor confirm_item_handoff has to count messages. A
-- message removed later does not unstamp it: they did talk.

alter table public.conversations
  add column both_messaged_at timestamptz;

comment on column public.conversations.both_messaged_at is
  'When the second party sent their first message. Set by messages_stamp_both_messaged; never by a client.';

-- Readable like the handoff columns; never writable by a client.
grant select (both_messaged_at) on public.conversations to authenticated;

-- Threads that already qualify.
update public.conversations c
   set both_messaged_at = (
     select max(first_sent) from (
       select min(m.created_at) as first_sent
         from public.messages m
        where m.conversation_id = c.id
        group by m.sender_id
     ) firsts
   )
 where (select count(distinct m.sender_id) from public.messages m where m.conversation_id = c.id) >= 2;

-- ---------------------------------------------------------------------------
-- The stamp
-- ---------------------------------------------------------------------------

create or replace function private.stamp_both_messaged()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations c
     set both_messaged_at = new.created_at
   where c.id = new.conversation_id
     and c.both_messaged_at is null
     and exists (
       select 1 from public.messages m
        where m.conversation_id = new.conversation_id
          and m.sender_id <> new.sender_id
     );
  return null;
end;
$$;

revoke execute on function private.stamp_both_messaged() from public, anon, authenticated;

create trigger messages_stamp_both_messaged
  after insert on public.messages
  for each row execute function private.stamp_both_messaged();

-- ---------------------------------------------------------------------------
-- conversation_summaries carries it (appended: create or replace keeps grants)
-- ---------------------------------------------------------------------------

create or replace view public.conversation_summaries
  with (security_invoker = on)
as
select c.id,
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
       (select jsonb_build_object(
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
         limit 1) as last_message,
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
       l.status as listing_status,
       c.both_messaged_at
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

-- ---------------------------------------------------------------------------
-- confirm_item_handoff refuses until both have messaged
-- ---------------------------------------------------------------------------

create or replace function public.confirm_item_handoff(p_conversation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  caller     uuid := (select auth.uid());
  conv       public.conversations%rowtype;
  lst_status public.listing_status;
  is_seller  boolean;
  recipient  uuid;
  note       text;
begin
  select * into conv from public.conversations c where c.id = p_conversation_id for update;

  if conv.id is null or caller is null or caller not in (conv.buyer_id, conv.seller_id) then
    raise exception 'Not a party to this conversation'
      using errcode = 'insufficient_privilege';
  end if;

  if conv.closed_at is not null then
    raise exception 'This conversation is closed'
      using errcode = 'check_violation', hint = 'thread_closed';
  end if;

  -- The question waits until both sides have actually talked: a "sold?"
  -- prompt on a thread the buyer only opened is noise, and a confirmation
  -- there can't describe a handoff that was ever arranged.
  if conv.both_messaged_at is null then
    raise exception 'You can confirm once you have both sent a message'
      using errcode = 'check_violation', hint = 'not_both_messaged';
  end if;

  select l.status into lst_status from public.listings l where l.id = conv.listing_id for update;

  if lst_status = 'sold' then
    raise exception 'This item has already been sold'
      using errcode = 'check_violation', hint = 'already_sold';
  end if;

  if lst_status not in ('active', 'reserved') then
    raise exception 'This listing is no longer available'
      using errcode = 'check_violation', hint = 'listing_unavailable';
  end if;

  is_seller := caller = conv.seller_id;
  recipient := case when is_seller then conv.buyer_id else conv.seller_id end;

  -- Already confirmed: a no-op, and no second notification.
  if (is_seller and conv.seller_sold_at is not null)
     or (not is_seller and conv.buyer_received_at is not null) then
    return;
  end if;

  if is_seller then
    update public.conversations set seller_sold_at = now() where id = conv.id
    returning * into conv;
  else
    update public.conversations set buyer_received_at = now() where id = conv.id
    returning * into conv;
  end if;

  if conv.seller_sold_at is not null and conv.buyer_received_at is not null then
    -- touch_listing() stamps sold_at on the transition.
    update public.listings set status = 'sold' where id = conv.listing_id;
    note := 'confirmed too. This item is now sold. Rate them.';
  elsif is_seller then
    note := 'marked this item sold. Have you received it?';
  else
    note := 'marked this item received. Have you sold it?';
  end if;

  -- Muting means no notifications, this kind included.
  if not exists (
    select 1 from public.conversation_mutes cm
     where cm.conversation_id = conv.id and cm.user_id = recipient
  ) then
    insert into public.notifications (user_id, kind, actor_id, conversation_id, body)
    values (recipient, 'handoff_confirmed', caller, conv.id, note);
  end if;
end;
$function$;

revoke execute on function public.confirm_item_handoff(uuid) from anon, public;
grant  execute on function public.confirm_item_handoff(uuid) to authenticated;
