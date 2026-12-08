-- Listing search: trigram indexes for partial-word matching.
--
-- Owns: pg_trgm and two GIN indexes. getListingFeed now matches each typed
--   word as a substring of title or description (ILIKE '%word%'), so "calc"
--   finds "Calculus" as you type; the search_vector GIN index only serves
--   whole stemmed words. Without these, a substring match scans every listing.

create extension if not exists pg_trgm with schema extensions;

create index if not exists listings_title_trgm_idx
  on public.listings using gin (title extensions.gin_trgm_ops);

create index if not exists listings_description_trgm_idx
  on public.listings using gin (description extensions.gin_trgm_ops);
