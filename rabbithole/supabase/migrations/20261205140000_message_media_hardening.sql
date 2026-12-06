-- Message media hardening -- review follow-ups to 20261205120000 and 20261205130000.
--
-- Owns:
--   * the uploader's delete policy, narrowed to objects no message points at
--   * explicit grants on notifications / conversation_mutes
--   * EXECUTE revoked on the two notification trigger functions
--   * message_media_cleanup, and remove_listing() filling it so the seller's
--     client can delete orphaned chat media through the Storage API
-- Does not own: deleting files server-side. v1 has no Edge Functions and
--   Supabase advises against SQL deletes on storage.objects (the file would
--   stay in the backing store), so the client does the delete.

-- ---------------------------------------------------------------------------
-- 1. A delivered attachment can't be deleted by its sender
-- ---------------------------------------------------------------------------

-- The old policy matched any object the caller owned, so a reported sender
-- could remove the evidence. A failed send's upload is never referenced, so
-- sendMediaMessage's cleanup still passes.
drop policy "uploaders remove their own media" on storage.objects;

create policy "uploaders remove their own unsent media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'message-media'
    and owner_id = (select auth.uid())::text
    and not exists (
      select 1 from public.messages m where m.media_path = storage.objects.name
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Read-only means revoked, not merely policy-less
-- ---------------------------------------------------------------------------

-- Supabase's default privileges grant authenticated everything on new public
-- tables; the earlier revoke skipped that role. Same pattern as orders.
revoke all on public.notifications from anon, authenticated, public;
grant select on public.notifications to authenticated;

revoke all on public.conversation_mutes from anon, authenticated, public;
grant select, insert, delete on public.conversation_mutes to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Trigger functions are not client-callable
-- ---------------------------------------------------------------------------

-- Matches 20261004090000_function_grants.sql, so has_function_privilege stays
-- a true list of what a client can call.
revoke execute on function public.notify_on_message() from public, anon, authenticated;
revoke execute on function public.notify_on_block() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Orphaned media cleanup
-- ---------------------------------------------------------------------------

-- Paths whose message was deleted by remove_listing(). Once the conversation
-- is gone no participant policy matches the file, so this row is what lets
-- the seller still see and delete it.
create table public.message_media_cleanup (
  path       text primary key,
  seller_id  uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index message_media_cleanup_seller_idx on public.message_media_cleanup (seller_id);

alter table public.message_media_cleanup enable row level security;

revoke all on public.message_media_cleanup from anon, authenticated, public;
grant select, delete on public.message_media_cleanup to authenticated;

create policy "sellers read their own cleanup rows"
  on public.message_media_cleanup for select to authenticated
  using (seller_id = (select auth.uid()));

create policy "sellers clear their own cleanup rows"
  on public.message_media_cleanup for delete to authenticated
  using (seller_id = (select auth.uid()));

-- Storage remove() needs SELECT as well as DELETE on the object.
create policy "sellers read media queued for cleanup"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'message-media'
    and exists (
      select 1 from public.message_media_cleanup c
       where c.path = storage.objects.name
         and c.seller_id = (select auth.uid())
    )
  );

create policy "sellers remove media queued for cleanup"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'message-media'
    and exists (
      select 1 from public.message_media_cleanup c
       where c.path = storage.objects.name
         and c.seller_id = (select auth.uid())
    )
  );

-- Same function as 20261117120000, plus the insert before the delete.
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

  -- Queue the threads' attachments before the cascade erases the paths.
  insert into public.message_media_cleanup (path, seller_id)
  select m.media_path, caller
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where c.listing_id = p_listing_id
     and m.media_path is not null
  on conflict (path) do nothing;

  -- Cascades to messages (messages.conversation_id ... on delete cascade).
  delete from public.conversations where listing_id = p_listing_id;
end;
$$;

revoke execute on function public.remove_listing(uuid) from anon, public;
grant execute on function public.remove_listing(uuid) to authenticated;
