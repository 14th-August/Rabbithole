-- listing_images: the direct-table path gets the checks set_listing_images makes.
--
-- set_listing_images is security invoker, so a client may still write this
-- table straight through PostgREST. The audit of 20261210160000 proved three
-- holes that way: a suspended account could add, change and delete photo rows
-- (and delete its files); any seller could rewrite a removed listing's photos,
-- the evidence a moderator removed it for; and an owner could point a row at
-- another user's file. This closes all three at the table, where Create's
-- insert passes too, and drops the default grants nothing here needs.

-- ---------------------------------------------------------------------------
-- 1. Grants: no anon access; authenticated may move a photo, not repoint it
-- ---------------------------------------------------------------------------

-- TRUNCATE and the rest were Supabase's defaults. TRUNCATE ignores RLS.
revoke all on public.listing_images from anon, public;
revoke update, truncate, references, trigger on public.listing_images from authenticated;
-- Position only: reordering is the one update a client makes. storage_path,
-- listing_id and id stay as inserted.
grant update (position) on public.listing_images to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Active accounts only -- the trigger every other owned table already has
-- ---------------------------------------------------------------------------

create trigger a1_require_active
  before insert or update or delete on public.listing_images
  for each row execute function private.require_active_actor();

-- ---------------------------------------------------------------------------
-- 3. Path shape on every insert, and removed listings frozen for clients
-- ---------------------------------------------------------------------------

create or replace function private.guard_listing_image()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lst public.listings%rowtype;
begin
  select * into lst
    from public.listings l
   where l.id = coalesce(new.listing_id, old.listing_id);

  -- A client may not touch a removed listing's photos: they are what a
  -- moderator removed it for. A cascade from a deleted listing finds no row
  -- and passes; so does a server job, which has no auth.uid().
  if lst.status = 'removed' and (select auth.uid()) is not null then
    raise exception 'A removed listing''s photos cannot be changed'
      using errcode = 'check_violation';
  end if;

  -- Exactly <seller>/<listing>/<name>.jpg -- what both listingImagePath and
  -- freshListingImagePath build, and what the seed writes. `is not true`, so
  -- a missing listing (null pattern) is refused rather than let through.
  if tg_op in ('INSERT', 'UPDATE') and (
    new.storage_path ~ (
      '^' || lst.seller_id::text || '/' || new.listing_id::text || '/[A-Za-z0-9_-]+\.jpg$'
    )
  ) is not true then
    raise exception 'A listing photo must be stored in its seller''s folder for that listing'
      using errcode = 'check_violation';
  end if;

  return coalesce(new, old);
end;
$$;

revoke execute on function private.guard_listing_image() from public, anon, authenticated;

-- a2_: after a1_require_active, so a suspended account hears that first.
create trigger a2_guard_listing_image
  before insert or update or delete on public.listing_images
  for each row execute function private.guard_listing_image();

-- ---------------------------------------------------------------------------
-- 4. Storage: deleting a file needs an active account, as uploading does
-- ---------------------------------------------------------------------------

-- Account deletion still works: the client removes the avatar before
-- delete_my_account marks the account deleted.
drop policy "a user deletes only their own objects" on storage.objects;
create policy "a user deletes only their own objects"
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('listing-images', 'avatars')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.is_account_active((select auth.uid()))
  );
