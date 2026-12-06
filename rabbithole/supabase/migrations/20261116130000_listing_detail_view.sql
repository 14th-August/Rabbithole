-- listing_detail -- the detail overlay's shape.
--
-- Owns: the composed row the detail sheet renders. Does not own: filtering --
--   this is a by-id fetch for a listing already visible somewhere (a feed
--   card), so unlike listing_summaries it is never narrowed to status =
--   'active' by its caller; the listings RLS policy alone is the gate.
--
-- Singular, matching my_profile's naming logic rather than listing_summaries'
-- plural: this view is always queried for exactly one row by id, never paged.

create view public.listing_detail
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

  -- Exactly ProfilePreview, same shape listing_summaries.seller already
  -- uses -- includes username, which the detail sheet shows and the feed
  -- card does not.
  jsonb_build_object(
    'id',           p.id,
    'username',     p.username,
    'avatar_path',  p.avatar_path,
    'rating_avg',   p.rating_avg,
    'rating_count', p.rating_count
  ) as seller,

  jsonb_build_object(
    'id',                 c.id,
    'parent_category_id', c.parent_category_id,
    'slug',                c.slug,
    'name',                c.name,
    'position',            c.position
  ) as category,

  -- The full spot, not listing_summaries' Pick<id,name> -- the detail sheet
  -- shows the spot's description too, which the feed card never does.
  case when s.id is not null then
    jsonb_build_object(
      'id', s.id, 'campus', s.campus, 'name', s.name,
      'description', s.description, 'is_active', s.is_active
    )
  end as meetup_spot,

  -- Every photo, ordered -- not just position 0 the way listing_summaries'
  -- primary_image is. [] for a listing with no photos, matching
  -- ListingDetail.images' own documented meaning.
  coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id',           i.id,
        'listing_id',   i.listing_id,
        'storage_path', i.storage_path,
        'position',     i.position,
        'width',        i.width,
        'height',       i.height
      )
      order by i.position asc
    )
      from public.listing_images i
     where i.listing_id = l.id
  ), '[]'::jsonb) as images,

  -- listing_summaries deliberately excludes tags ("every column here is a
  -- cost paid on every scroll") -- the detail sheet is the one place that
  -- cost is worth paying, once, for one listing.
  coalesce((
    select jsonb_agg(
      jsonb_build_object('id', t.id, 'name', t.name)
      order by t.name asc
    )
      from public.listing_tags lt
      join public.tags t on t.id = lt.tag_id
     where lt.listing_id = l.id
  ), '[]'::jsonb) as tags,

  -- Per-viewer, same reason listing_summaries.is_saved is.
  exists (
    select 1
      from public.saved_listings sl
     where sl.listing_id = l.id
       and sl.user_id = (select auth.uid())
  ) as is_saved

from public.listings l
join public.profiles p on p.id = l.seller_id
join public.categories c on c.id = l.category_id
left join public.meetup_spots s on s.id = l.default_meetup_spot_id;

-- security_invoker = on is load-bearing, same as listing_summaries: without
-- it this view runs as its owner, bypasses the listings SELECT policy
-- ("live listings are visible; drafts and removals are not"), and would
-- return any listing to any caller regardless of status or ownership.
comment on view public.listing_detail is
  'Detail sheet shape for ListingDetail. security_invoker = on is load-bearing: it keeps the listings RLS policy in force, same as listing_summaries.';

revoke all on public.listing_detail from anon, public;
grant select on public.listing_detail to authenticated;
