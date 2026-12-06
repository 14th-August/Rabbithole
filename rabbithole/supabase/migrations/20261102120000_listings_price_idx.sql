/*
 * Date: 2026-11-02
 * Indexes for the Discover filter sheet's price sort.
 * Used by getListingFeed in src/lib/queries/listings.ts when sort is price_high
 * or price_low.
*/

-- The filter sheet can now order the feed by price, and nothing in the schema
-- had price_cents as a key column. Without these the planner scans the active
-- set and top-N heapsorts it on every page -- the same failure listings_recent_idx
-- was added to fix on 2026-10-30, and it gets worse with offset, not page size.
--
-- `id` is in the key, not just along for the ride: price_cents ties constantly
-- (every free listing is 0, textbooks cluster on round numbers) and Postgres
-- guarantees no order among equal keys, so OFFSET pagination repeats and drops
-- rows without it. getListingFeed orders `id` in the SAME direction as the
-- price, which is what lets one btree serve both directions on a backward scan;
-- a mixed direction would need its own index.
--
-- Partial on status, matching listings_recent_idx and listings_category_idx:
-- the feed only ever wants live rows.
create index listings_price_idx
  on public.listings (price_cents, id)
  where status = 'active';

-- The campus-scoped half of the same sort. listings_feed_idx leads on campus
-- but orders on bumped_at, so it can serve the predicate and never the price
-- ordering.
create index listings_campus_price_idx
  on public.listings (campus, price_cents, id)
  where status = 'active';
