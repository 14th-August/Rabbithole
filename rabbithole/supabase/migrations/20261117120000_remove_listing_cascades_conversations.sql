-- remove_listing — delisting a seller's own listing, cascading to chat.
--
-- Owns: the one state transition removeListing() makes from the client.
--   conversations has no UPDATE or DELETE policy at all (same reasoning as
--   orders -- every write is a SECURITY DEFINER function), so the delete this
--   needs cannot happen as a plain client statement; this function is that
--   statement, with the ownership/status check the client update used to
--   rely on RLS alone for.
-- Does not own: anything about `sold` -- confirm_handoff() (see
--   20261003090000_orders_and_functions.sql) leaves conversations alone on
--   purpose, and `sold` is not in the status set below, so a sold listing's
--   threads are never in scope here.

create or replace function public.remove_listing(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  lst    public.listings%rowtype;
begin
  select * into lst from public.listings l where l.id = p_listing_id for update;

  if lst.id is null then
    raise exception 'No such listing' using errcode = 'no_data_found';
  end if;

  if lst.seller_id <> caller then
    raise exception 'Only the seller can remove a listing'
      using errcode = 'insufficient_privilege';
  end if;

  if lst.status not in ('draft', 'active', 'reserved') then
    raise exception 'This listing can no longer be removed'
      using errcode = 'check_violation';
  end if;

  update public.listings set status = 'removed' where id = p_listing_id;

  -- Cascades to messages (messages.conversation_id ... on delete cascade).
  -- Every buyer's thread about this listing goes with it -- the seller was
  -- told exactly that before tapping Remove.
  delete from public.conversations where listing_id = p_listing_id;
end;
$$;

revoke execute on function public.remove_listing(uuid) from anon, public;
grant execute on function public.remove_listing(uuid) to authenticated;
