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

drop view public.listing_detail;

drop table public.listing_tags;
drop table public.tags;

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

grant select on public.listing_detail to authenticated;

-- ---------------------------------------------------------------------------
-- Textbooks: one category, no subjects
-- ---------------------------------------------------------------------------

-- Primary category: a subject becomes Textbooks.
update public.listings l
   set category_id = c.parent_category_id
  from public.categories c
 where l.category_id = c.id
   and c.parent_category_id = '10000000-0000-4000-8000-000000000001';

-- Secondary categories: a subject becomes Textbooks, unless that is already
-- the listing's primary (the trigger forbids a secondary equal to the primary)
-- or already a secondary.
insert into public.listing_categories (listing_id, category_id)
select distinct lc.listing_id, '10000000-0000-4000-8000-000000000001'::uuid
  from public.listing_categories lc
  join public.categories c on c.id = lc.category_id
  join public.listings l on l.id = lc.listing_id
 where c.parent_category_id = '10000000-0000-4000-8000-000000000001'
   and l.category_id <> '10000000-0000-4000-8000-000000000001'
on conflict do nothing;

delete from public.listing_categories lc
 using public.categories c
 where c.id = lc.category_id
   and c.parent_category_id = '10000000-0000-4000-8000-000000000001';

delete from public.categories
 where parent_category_id = '10000000-0000-4000-8000-000000000001';
