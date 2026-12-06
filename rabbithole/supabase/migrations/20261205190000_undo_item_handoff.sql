-- undo_item_handoff -- take back your own "sold" / "received" while the other
-- side hasn't confirmed yet.
--
-- Owns: the RPC, which clears the caller's stamp and withdraws the
--   notification it sent.
-- Not after both confirm: by then the listing is sold and completed_sales
--   counted, and unwinding a finished sale is a different feature.

create or replace function public.undo_item_handoff(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller    uuid := (select auth.uid());
  conv      public.conversations%rowtype;
  is_seller boolean;
  recipient uuid;
begin
  select * into conv from public.conversations c where c.id = p_conversation_id for update;

  if conv.id is null or caller is null or caller not in (conv.buyer_id, conv.seller_id) then
    raise exception 'Not a party to this conversation'
      using errcode = 'insufficient_privilege';
  end if;

  if conv.seller_sold_at is not null and conv.buyer_received_at is not null then
    raise exception 'Both sides confirmed; the sale is complete'
      using errcode = 'check_violation', hint = 'already_sold';
  end if;

  is_seller := caller = conv.seller_id;
  recipient := case when is_seller then conv.buyer_id else conv.seller_id end;

  if (is_seller and conv.seller_sold_at is null)
     or (not is_seller and conv.buyer_received_at is null) then
    raise exception 'Nothing to undo'
      using errcode = 'check_violation', hint = 'not_confirmed';
  end if;

  if is_seller then
    update public.conversations set seller_sold_at = null where id = conv.id;
  else
    update public.conversations set buyer_received_at = null where id = conv.id;
  end if;

  -- Withdraw the "marked this item sold/received" notice it sent.
  delete from public.notifications
   where user_id = recipient
     and actor_id = caller
     and conversation_id = conv.id
     and kind = 'handoff_confirmed';
end;
$$;

revoke execute on function public.undo_item_handoff(uuid) from anon, public;
grant  execute on function public.undo_item_handoff(uuid) to authenticated;
