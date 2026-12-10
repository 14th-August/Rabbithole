-- set_listing_images -- replace a listing's photo set in one transaction.
--
-- Removing, reordering and adding photos is three statements; as separate
-- PostgREST calls a failure between them can leave no row at position 0, and
-- the feed's cover is `position = 0`, so the card goes blank with no error.
-- Security invoker: the owner can already make every one of these writes, so
-- this adds atomicity, not privilege, and RLS stays the authorization layer.
-- Any status but removed may change photos -- the same set Uploads opens Edit for.
-- 1 to 4 photos, MAX_LISTING_PHOTOS in src/lib/queries/listings.ts; the
-- position CHECK's 0-7 is the schema ceiling, this is the product rule.
-- SQL cannot delete storage objects, so the removed paths are returned for the
-- client to delete after this commits.

create or replace function public.set_listing_images(
  p_listing_id uuid,
  p_images     jsonb
)
returns text[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  caller  uuid := (select auth.uid());
  lst     public.listings%rowtype;
  pattern text;
  kept    uuid[];
  removed text[];
begin
  -- FOR UPDATE: two devices saving at once take turns instead of interleaving.
  -- Under invoker RLS hides another seller's row, so "missing" and "not yours"
  -- look alike here; both are refused rather than trusting a zero-row write.
  select * into lst from public.listings l where l.id = p_listing_id for update;

  if lst.id is null or lst.seller_id <> caller then
    raise exception 'Only the seller can change a listing''s photos'
      using errcode = 'insufficient_privilege';
  end if;

  if not public.is_account_active(caller) then
    raise exception 'This account cannot change listings right now'
      using errcode = 'insufficient_privilege';
  end if;

  if lst.status = 'removed' then
    raise exception 'A removed listing''s photos cannot be changed'
      using errcode = 'check_violation';
  end if;

  -- `is null` first: a SQL NULL makes both tests below NULL, not true, and
  -- the RAISE would be skipped -- then the delete further down drops every photo.
  if p_images is null
     or jsonb_typeof(p_images) is distinct from 'array'
     or jsonb_array_length(p_images) not between 1 and 4 then
    raise exception 'A listing needs between 1 and 4 photos'
      using errcode = 'check_violation';
  end if;

  -- Each element is a kept photo {"id"} or a new one {"storage_path", "width",
  -- "height"}; its index is its position.
  select coalesce(array_agg((e->>'id')::uuid), '{}')
    into kept
    from jsonb_array_elements(p_images) e
   where e ? 'id';

  -- Every kept id must be this listing's, and named once. Counting distinct
  -- matches against the array's length catches a foreign id and a repeat alike.
  if (select count(distinct i.id) from public.listing_images i
       where i.listing_id = p_listing_id and i.id = any (kept))
     <> cardinality(kept) then
    raise exception 'A kept photo does not belong to this listing'
      using errcode = 'check_violation';
  end if;

  -- New paths must be exactly <seller>/<listing>/<name>.jpg, the shape
  -- freshListingImagePath builds: anchored, one segment, no `..` or `%`, so a
  -- row can never be pointed at someone else's file. The uuids hold only hex
  -- and hyphens, which mean nothing to a regex.
  pattern := '^' || caller::text || '/' || p_listing_id::text || '/[A-Za-z0-9_-]+\.jpg$';
  if exists (
    select 1 from jsonb_array_elements(p_images) e
     where not e ? 'id'
       and coalesce(e->>'storage_path', '') !~ pattern
  ) then
    raise exception 'A new photo is outside this listing''s folder'
      using errcode = 'check_violation';
  end if;

  -- A new photo must really be new: one reusing a path already on this listing
  -- would have that path returned as removed, and the client would delete a
  -- file the new row still points at. Repeats within the payload, likewise.
  if exists (
    select 1 from jsonb_array_elements(p_images) e
      join public.listing_images i
        on i.listing_id = p_listing_id and i.storage_path = e->>'storage_path'
     where not e ? 'id'
  ) or (
    select count(*) <> count(distinct e->>'storage_path')
      from jsonb_array_elements(p_images) e
     where not e ? 'id'
  ) then
    raise exception 'A new photo repeats one already on this listing'
      using errcode = 'check_violation';
  end if;

  with gone as (
    delete from public.listing_images i
     where i.listing_id = p_listing_id and not (i.id = any (kept))
    returning i.storage_path
  )
  select coalesce(array_agg(storage_path), '{}') into removed from gone;

  -- The unique (listing_id, position) is deferred to commit, so kept photos
  -- may swap places here without tripping it mid-statement.
  update public.listing_images i
     set position = e.idx - 1
    from jsonb_array_elements(p_images) with ordinality as e(val, idx)
   where e.val ? 'id' and i.id = (e.val->>'id')::uuid;

  insert into public.listing_images (listing_id, storage_path, position, width, height)
  select p_listing_id,
         e.val->>'storage_path',
         e.idx - 1,
         (e.val->>'width')::integer,
         (e.val->>'height')::integer
    from jsonb_array_elements(p_images) with ordinality as e(val, idx)
   where not e.val ? 'id';

  return removed;
end;
$$;

revoke execute on function public.set_listing_images(uuid, jsonb) from public, anon;
grant execute on function public.set_listing_images(uuid, jsonb) to authenticated;
