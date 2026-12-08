-- Remove tags entirely, and fold the Textbooks subjects into Textbooks.
--
-- Owns:
--   * dropping public.tags, public.listing_tags (their policies, indexes and
--     the a0 tag rate-limit trigger go with them) and private.rate_limit_tag()
--   * listing_detail rebuilt without its `tags` column -- a view can't drop a
--     column in place, so it is dropped and recreated with the same grants
--   * moving every listing filed under a Textbooks subject (Biology,
--     Chemistry, Mathematics, Nursing, Psychology) to Textbooks, then deleting
--     those subject rows
-- Keeps: categories.parent_category_id and enforce_category_depth(). The tree
--   is simply flat now; the column costs nothing and dropping it would ripple
--   through the views for no user-visible gain.

-- ---------------------------------------------------------------------------
-- Tags
-- ---------------------------------------------------------------------------

drop view if exists public.listing_detail;

drop table if exists public.listing_tags;
drop table if exists public.tags;

drop function if exists private.rate_limit_tag();

-- Same as 20261116130000 without `tags`.
create view public.listing_detail
with (security_invoker = on) as
select
  l.id,
  l.seller_id,
  l.category_id,
  l.title,
  l.description,
  l.price_cents,
  l.condition,
  l.status,
  l.campus,
  l.pickup_hint,
  l.is_negotiable,
  l.accepts_cash,
  l.accepts_etransfer,
  l.bumped_at,
  l.expires_at,
  l.created_at,
  l.updated_at,
  l.sold_at,
  jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'avatar_path', p.avatar_path,
    'rating_avg', p.rating_avg,
    'rating_count', p.rating_count
  ) as seller,
  jsonb_build_object(
    'id', c.id,
    'parent_category_id', c.parent_category_id,
    'slug', c.slug,
    'name', c.name,
    'position', c.position
  ) as category,
  case
    when s.id is not null then jsonb_build_object(
      'id', s.id,
      'campus', s.campus,
      'name', s.name,
      'description', s.description,
      'is_active', s.is_active
    )
    else null
  end as meetup_spot,
  coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', i.id,
        'listing_id', i.listing_id,
        'storage_path', i.storage_path,
        'position', i.position,
        'width', i.width,
        'height', i.height
      )
      order by i.position
    )
      from public.listing_images i
     where i.listing_id = l.id
  ), '[]'::jsonb) as images,
  exists (
    select 1 from public.saved_listings sl
     where sl.listing_id = l.id
       and sl.user_id = (select auth.uid())
  ) as is_saved
from public.listings l
join public.profiles p on p.id = l.seller_id
join public.categories c on c.id = l.category_id
left join public.meetup_spots s on s.id = l.default_meetup_spot_id;

comment on view public.listing_detail is
  'Detail sheet shape for ListingDetail. security_invoker = on is load-bearing: it keeps the listings RLS policy in force, same as listing_summaries.';

-- A recreated view gets Supabase's default grants (anon included); restate
-- the original lockdown from 20261116130000.
revoke all on public.listing_detail from anon, public;
grant select on public.listing_detail to authenticated;

-- ---------------------------------------------------------------------------
-- Textbooks: one category, no subjects
-- ---------------------------------------------------------------------------

-- Listings with a subject as a secondary category, before those rows go.
create temp table subject_secondaries on commit drop as
select distinct lc.listing_id
  from public.listing_categories lc
  join public.categories c on c.id = lc.category_id
 where c.parent_category_id = '10000000-0000-4000-8000-000000000001';

-- Delete subject secondaries first: inserting Textbooks before this would
-- trip the three-secondary cap on a listing that already had three.
delete from public.listing_categories lc
 using public.categories c
 where c.id = lc.category_id
   and c.parent_category_id = '10000000-0000-4000-8000-000000000001';

-- Primary category: a subject becomes Textbooks. A data move, not an edit:
-- listings_touch would stamp updated_at as if the seller edited it, and
-- listings_validate would re-check (and could refuse on) an unrelated,
-- since-deactivated meetup spot.
alter table public.listings disable trigger listings_touch;
alter table public.listings disable trigger listings_validate;

update public.listings l
   set category_id = c.parent_category_id
  from public.categories c
 where l.category_id = c.id
   and c.parent_category_id = '10000000-0000-4000-8000-000000000001';

alter table public.listings enable trigger listings_touch;
alter table public.listings enable trigger listings_validate;

-- Those listings get Textbooks as a secondary instead -- unless it is now
-- their primary.
insert into public.listing_categories (listing_id, category_id)
select s.listing_id, '10000000-0000-4000-8000-000000000001'::uuid
  from subject_secondaries s
  join public.listings l on l.id = s.listing_id
 where l.category_id <> '10000000-0000-4000-8000-000000000001'
on conflict do nothing;

-- A listing whose primary just became Textbooks may already have listed it as
-- a secondary; a secondary never equals the primary.
delete from public.listing_categories lc
 using public.listings l
 where l.id = lc.listing_id
   and lc.category_id = l.category_id;

delete from public.categories
 where parent_category_id = '10000000-0000-4000-8000-000000000001';
