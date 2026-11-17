-- listing_summaries -- widened to carry search_vector.
--
-- Owns: making the feed's keyword search possible. Does not own: ranking --
--   this is matching only; relevance ordering is a separate feature.
--
-- create or replace view, not drop + recreate: appending a column at the end
-- is the one change this form allows without touching the view's existing
-- output columns, and it is what lets the existing grants
-- (revoke all from anon, public; grant select to authenticated, set in
-- 20260918132203_views.sql) carry over untouched -- the view's OID doesn't
-- change, so there is nothing to re-grant here.

create or replace view public.listing_summaries
with (security_invoker = on)
as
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

  -- Exactly ProfilePreview — the Pick<> in src/types/profile.ts is a standing
  -- statement of how much profile data the feed costs us to join. Widening it
  -- here is a query-cost decision and should be made in both places at once.
  --
  -- design-rules.md: trust display scales with price, so rating and count are
  -- on the card, not only on detail.
  jsonb_build_object(
    'id',           p.id,
    'username',     p.username,
    'avatar_path',  p.avatar_path,
    'rating_avg',   p.rating_avg,
    'rating_count', p.rating_count
  ) as seller,

  -- Pickup feasibility is a first-class signal per design-rules.md — a buyer
  -- needs to know a couch is in Powell River BEFORE messaging, not after.
  case when s.id is not null then
    jsonb_build_object('id', s.id, 'name', s.name)
  end as meetup_spot,

  -- NULL when there is no position-0 row, which is exactly what
  -- `ListingImage | null` means. Photoless listings are a real, common case.
  -- width and height let the card reserve the right box before the image
  -- loads, instead of reflowing the grid when it arrives.
  (
    select jsonb_build_object(
      'id',           i.id,
      'listing_id',   i.listing_id,
      'storage_path', i.storage_path,
      'position',     i.position,
      'width',        i.width,
      'height',       i.height
    )
      from public.listing_images i
     where i.listing_id = l.id
       and i.position = 0
  ) as primary_image,

  -- So a card can show "1/4" without fetching the rest.
  (
    select count(*)::integer
      from public.listing_images i
     where i.listing_id = l.id
  ) as image_count,

  -- Per-viewer, so this column cannot be cached globally.
  exists (
    select 1
      from public.saved_listings sl
     where sl.listing_id = l.id
       and sl.user_id = (select auth.uid())
  ) as is_saved,

  -- APPENDED, not inserted among the columns above -- create or replace view
  -- only allows adding output columns at the end. Selected so .textSearch()
  -- can filter on it; LISTING_SUMMARY_COLUMNS in src/lib/queries/listings.ts
  -- never names it in a select(), so it is a filter, not a byte any caller
  -- actually pays to receive.
  l.search_vector

from public.listings l
join public.profiles p on p.id = l.seller_id
left join public.meetup_spots s on s.id = l.default_meetup_spot_id;

comment on view public.listing_summaries is
  'Feed shape for ListingSummary. security_invoker = on is load-bearing: it keeps the listings RLS policy in force and resolves is_saved per viewer. search_vector is selected for .textSearch() to filter on, and excluded from every app-level column list.';
