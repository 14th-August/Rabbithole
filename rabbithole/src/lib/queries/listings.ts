/*
 * Date: 2026-11-02
 * Reading and writing listings: the Browse feed, createListing's post, and saving an edit.
 * Used by Discover, Saved, Uploads, create.tsx and edit/[id].tsx.
*/

import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";
import { priceRangeForToken, searchTokens } from "@/lib/utils";
import type {
  Campus,
  Json,
  Listing,
  ListingCondition,
  ListingDetail,
  ListingSummary,
  TablesInsert,
} from "@/types";

import { fail, ok, requireRows, toMessage } from "./errors";
import { viewRow, viewRows } from "./rows";
import {
  removeListingImages,
  sweepMessageMediaCleanup,
  uploadListingImage,
  uploadNewListingImage,
  type ImageAsset,
} from "./storage";

/** The columns of `listings` {@link Listing} declares -- not `*`, since
 *  `search_vector` is a generated tsvector no type carries and the largest
 *  column on the row. */
const LISTING_COLUMNS =
  "id, seller_id, category_id, default_meetup_spot_id, title, description, " +
  "price_cents, condition, status, pickup_hint, campus, is_negotiable, " +
  "accepts_cash, accepts_etransfer, created_at, bumped_at, expires_at, " +
  "updated_at, sold_at";

/** The columns of `listing_summaries` {@link ListingSummary} declares -- not
 *  `*`, so `search_vector` (now selected by the view so .textSearch() can
 *  filter on it) stays a filter and never a selected byte. */
const LISTING_SUMMARY_COLUMNS =
  "id, seller_id, category_id, title, description, price_cents, condition, " +
  "status, campus, pickup_hint, is_negotiable, accepts_cash, accepts_etransfer, " +
  "bumped_at, expires_at, created_at, updated_at, sold_at, seller, " +
  "meetup_spot, primary_image, image_count, is_saved";

/** Listings per page: two columns of ten. getListingFeed asks for one more
 *  row than this to learn whether a next page exists. */
export const FEED_PAGE_SIZE = 20;

/** One page of the Browse feed. Satisfies `PageOf<ListingSummary>`
 *  structurally, so `usePaged` consumes it with no wrapper. */
export interface ListingFeedPage {
  /** Up to {@link FEED_PAGE_SIZE} rows, freshest first. */
  items: ListingSummary[];

  /** Whether a further page exists. Derived from an extra row rather than a
   *  `count`, so asking costs nothing. */
  hasMore: boolean;
}

/** How the Browse feed is ordered. Two dimensions, four members, and only one
 *  can be active -- the filter sheet shows price and recency as separate rows
 *  but they write the same slot. */
export type FeedSort = "newest" | "oldest" | "price_high" | "price_low";

/** Each sort's column and direction. Recency is `bumped_at`, never
 *  `created_at` -- renewing a listing lifts it without backdating it. */
const SORTS: Record<FeedSort, { column: "bumped_at" | "price_cents"; ascending: boolean }> = {
  newest: { column: "bumped_at", ascending: false },
  oldest: { column: "bumped_at", ascending: true },
  price_high: { column: "price_cents", ascending: false },
  price_low: { column: "price_cents", ascending: true },
};

/** Everything {@link getListingFeed} takes beyond the client. */
export interface ListingFeedOptions {
  /** Omitted is every campus at once -- Discover's default, since whether a
   *  textbook is worth a ferry is the student's call, not the feed's. */
  campus?: Campus;

  /** 0-based. Page 0 is the first {@link FEED_PAGE_SIZE} listings. */
  page?: number;

  /** A seller whose own listings to leave out. A product rule, not a security
   *  boundary -- RLS is the authorization layer. */
  excludeSellerId?: string;

  /** Categories to match -- any of them. Omitted or empty is every category. */
  categoryIds?: readonly string[];

  /** The most a listing may cost, in cents, inclusive. `0` is free only, not
   *  "no limit" -- checked against `undefined`, never for truthiness. Omitted
   *  is no ceiling. */
  maxPriceCents?: number;

  /** How to order the page. Defaults to `newest`. */
  sort?: FeedSort;

  /** Search text. Every word must appear in the title or description, as
   *  part of a word ("calc" finds "Calculus") or as a stemmed prefix
   *  ("textbook" finds "textbooks"). No letters or digits is the same as omitted.
   *  Matching only -- results still order by `sort`, not by relevance. */
  search?: string;
}

/*
* Def: getMaxListingPrice
* Desc: The highest price among live listings, in cents -- the top of
* Discover's price slider. Deliberately unfiltered by campus or category, or
* the ceiling would jump under your finger as you narrowed.
* Return: the price, or `0` when nothing is live, the signal to offer no slider.
*/
export async function getMaxListingPrice(db: Db): Promise<AsyncResult<number>> {
  const { data, error } = await db
    .from("listings")
    .select("price_cents")
    .eq("status", "active")
    .order("price_cents", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return fail(toMessage(error));

  return ok(data?.price_cents ?? 0);
}

/*
* Def: getListingFeed
* Desc: One page of live listings, narrowed and ordered by the filter sheet.
* `status` is filtered here rather than left to RLS, since the SELECT policy
* admits sold and expired rows too -- a buyer holding a link should still see
* them, but the feed must not. Every sort carries an `id` tiebreak for a
* stable total order across pages.
* Return: the page, or `[]` with no error when nothing matches.
*/
export async function getListingFeed(
  db: Db,
  options: ListingFeedOptions,
): Promise<AsyncResult<ListingFeedPage>> {
  const page = options.page ?? 0;
  const from = page * FEED_PAGE_SIZE;

  // One past the page, not a `count`. `.range` is inclusive at both ends, so
  // this asks for FEED_PAGE_SIZE + 1 rows: if the extra one comes back there is
  // another page. An exact count would mean a second scan of the whole campus
  // on every scroll, to render a number nothing displays.
  const filtered = db
    .from("listing_summaries")
    .select(LISTING_SUMMARY_COLUMNS)
    .eq("status", "active");

  // Narrowing to one campus is the indexed path: listings_feed_idx leads on
  // campus. Unscoped, the planner takes listings_recent_idx, which exists for
  // that. Predicate ORDER is irrelevant -- Postgres reorders conjuncts freely;
  // dropping campus is what changes the plan.
  const scoped =
    options.campus === undefined ? filtered : filtered.eq("campus", options.campus);

  // Your own listings are yours to manage on Uploads, not to browse past on
  // Discover. Unindexed, and deliberately so: a filter on an already ordered
  // scan, not a second sort.
  const visible =
    options.excludeSellerId === undefined
      ? scoped
      : scoped.neq("seller_id", options.excludeSellerId);

  // An empty array would mean "match nothing", which no caller wants and which
  // reads as a bug on screen. Omitted and empty are both "every category".
  const categorised =
    options.categoryIds === undefined || options.categoryIds.length === 0
      ? visible
      : visible.in("category_id", options.categoryIds);

  // `=== undefined`, never a falsiness test: 0 is "free only", and a caller
  // testing truthiness here would silently drop that filter.
  const capped =
    options.maxPriceCents === undefined
      ? categorised
      : categorised.lte("price_cents", options.maxPriceCents);

  // One AND-ed group per word, each an OR of: a substring of the title or
  // description (what makes "calc" find "Calculus" as you type -- full-text
  // alone only matches whole stemmed words), or a stemmed prefix on
  // search_vector (what lets "textbook" find "textbooks"), or for a number,
  // the price in that dollar (what lets "80" find a listing at $80.50).
  // searchTokens leaves only letters and digits, so nothing in a token is
  // filter syntax. Matching only, no relevance ordering: results order by `sort`.
  const searched = searchTokens(options.search ?? "").reduce((query, token) => {
    const price = priceRangeForToken(token);
    const priceMatch =
      price === null ? "" : `,and(price_cents.gte.${price.min},price_cents.lte.${price.max})`;

    return query.or(
      `title.ilike.*${token}*,description.ilike.*${token}*,search_vector.fts(english)."${token}:*"${priceMatch}`,
    );
  }, capped);

  const sort = SORTS[options.sort ?? "newest"];

  // Applied after the filters because .order/.range return a transform builder,
  // which has no .eq to append to.
  const { data, error } = await searched
    .order(sort.column, { ascending: sort.ascending })
    // The tiebreak that makes OFFSET deterministic, not a nicety. price_cents
    // ties constantly -- every free listing is 0 -- and Postgres guarantees no
    // order among equal keys, so a page boundary inside a block of equal prices
    // repeats and drops rows with no concurrent writes at all. Same direction
    // as the key, so one btree serves both directions on a backward scan.
    .order("id", { ascending: sort.ascending })
    .range(from, from + FEED_PAGE_SIZE);

  if (error) return fail(toMessage(error));

  const rows = viewRows<ListingSummary>(data);
  const hasMore = rows.length > FEED_PAGE_SIZE;

  // The probe row is never rendered. Handing it to the caller would put 21
  // cards on a 20-card page and then show it again at the top of the next one.
  return ok({
    items: hasMore ? rows.slice(0, FEED_PAGE_SIZE) : rows,
    hasMore,
  });
}

/*
* Def: getListingDetail
* Desc: One listing's full detail, by id, for the overlay a feed card taps
* through to. Reads `listing_detail`, which carries the same security_invoker
* RLS boundary listing_summaries does -- no extra status filter is needed
* here the way getListingFeed needs one, since this is a by-id fetch for a
* listing already visible somewhere, not a browse.
* Return: the row, or a failure when it doesn't exist or isn't visible to the caller.
*/
export async function getListingDetail(
  db: Db,
  listingId: string,
): Promise<AsyncResult<ListingDetail>> {
  const { data, error } = await db
    .from("listing_detail")
    .select("*")
    .eq("id", listingId)
    .maybeSingle();

  if (error) return fail(toMessage(error));
  if (data === null) return fail("We couldn't find that listing.");

  return ok(viewRow<ListingDetail>(data));
}

/*
* Def: getMyListings
* Desc: One page of everything this seller has posted, every status except
* removed -- listings_seller_idx (seller_id, created_at desc) is built for
* exactly this, and the owner-sees-own-drafts clause in the listings SELECT
* policy is what makes a draft visible here at all. Removed is excluded:
* remove_listing() already deleted its conversations, and Uploads has
* nothing left to do with a dead listing either. Ordered by created_at,
* not bumped_at: this is "what have I posted", not a feed to browse.
* `sellerId` takes `null` so Uploads' usePaged fetcher can pass its own
* viewer id straight through for the one render before the session settles,
* the same moment every other screen's "non-null by mount" comment covers --
* here it is checked rather than assumed, since this query cannot run at all
* without it.
* Return: the page, or `[]` with no error when nothing's been posted.
*/
export async function getMyListings(
  db: Db,
  sellerId: string | null,
  page = 0,
): Promise<AsyncResult<ListingFeedPage>> {
  if (sellerId === null) return ok({ items: [], hasMore: false });

  const from = page * FEED_PAGE_SIZE;

  const { data, error } = await db
    .from("listing_summaries")
    .select(LISTING_SUMMARY_COLUMNS)
    .eq("seller_id", sellerId)
    // Removed is the one status this list doesn't carry forward -- removing
    // takes its conversations with it, and Uploads has nothing left to show
    // for it either.
    .neq("status", "removed")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + FEED_PAGE_SIZE);

  if (error) return fail(toMessage(error));

  const rows = viewRows<ListingSummary>(data);
  const hasMore = rows.length > FEED_PAGE_SIZE;

  return ok({
    items: hasMore ? rows.slice(0, FEED_PAGE_SIZE) : rows,
    hasMore,
  });
}

/*
* Def: getSellerActiveListings
* Desc: One page of another user's listings for their profile: active only,
* newest first, through listings_seller_idx like getMyListings. Not
* getMyListings itself, which is the owner's view and carries drafts, expired
* and sold rows -- RLS would hide the drafts here anyway, but not the rest.
* Return: the page, or `[]` with no error when they have nothing for sale.
*/
export async function getSellerActiveListings(
  db: Db,
  sellerId: string,
  page = 0,
): Promise<AsyncResult<ListingFeedPage>> {
  const from = page * FEED_PAGE_SIZE;

  const { data, error } = await db
    .from("listing_summaries")
    .select(LISTING_SUMMARY_COLUMNS)
    .eq("seller_id", sellerId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + FEED_PAGE_SIZE);

  if (error) return fail(toMessage(error));

  const rows = viewRows<ListingSummary>(data);
  const hasMore = rows.length > FEED_PAGE_SIZE;

  return ok({
    items: hasMore ? rows.slice(0, FEED_PAGE_SIZE) : rows,
    hasMore,
  });
}

/*
* Def: countSellerActiveListings
* Desc: The profile's "N Available Items" -- a head-only count, so no rows
* cross the wire. Read from `listings`, not the view: the count needs no joins.
* Return: the count.
*/
export async function countSellerActiveListings(
  db: Db,
  sellerId: string,
): Promise<AsyncResult<number>> {
  const { count, error } = await db
    .from("listings")
    .select("id", { count: "exact", head: true })
    .eq("seller_id", sellerId)
    .eq("status", "active");

  if (error) return fail(toMessage(error));

  return ok(count ?? 0);
}

/*
* Def: renewListing
* Desc: Calls the renew_listing RPC -- built, reviewed, and never called
* until now. It only accepts an active or expired listing owned by the
* caller, bumping it and resetting its 30-day clock in one statement. Rate
* limited server-side: once a day per listing, 20 a day per seller.
* Return: ok(null) on success.
*/
export async function renewListing(db: Db, listingId: string): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("renew_listing", { p_listing_id: listingId });

  // The generic rate-limit line says "wait a moment"; here the wait is a day.
  if (error?.code === "PT429") {
    return fail("You can renew each listing once a day, and up to 20 a day in total.");
  }
  if (error) return fail(toMessage(error));
  return ok(null);
}

/*
* Def: removeListing
* Desc: Calls the remove_listing RPC. conversations has no client UPDATE or
* DELETE policy -- every buyer's thread about this listing is deleted
* server-side, in the same transaction as the status change, which a plain
* client `.update()` could never do on its own. The threads' chat media is
* queued by the RPC and swept here without waiting -- an unswept file costs
* storage, not correctness.
* Return: ok(null) once the listing is removed and its conversations gone.
*/
export async function removeListing(db: Db, listingId: string): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("remove_listing", { p_listing_id: listingId });

  if (error) return fail(toMessage(error));
  void sweepMessageMediaCleanup(db);
  return ok(null);
}

/** One photo in a listing's picker: already on the listing, or newly picked.
 *  Kept photos carry the row id and their public URL; new ones are an
 *  ImageAsset, whose `uri` must stay a local file -- an https URL in one would
 *  compile, then fail to upload on native and quietly re-upload on web. */
export type ListingPhoto =
  | { kind: "kept"; id: string; uri: string }
  | ({ kind: "new" } & ImageAsset);

/** What {@link updateListing} may change -- exactly create.tsx's own fields.
 *  Photos go through {@link saveListingPhotos} instead; the meetup spot and the
 *  pickup hint have no control on either form, and an old hint is left as is. */
export interface ListingEdit {
  title: string;
  description: string;
  price_cents: number;
  condition: ListingCondition;
  campus: Campus;
  accepts_cash: boolean;
  accepts_etransfer: boolean;
  category_id: string;
}

/*
* Def: updateListing
* Desc: Writes the seller's own edits. `.select()` is what proves the row
* changed: an UPDATE refused by RLS matches zero rows and reports no error.
* Return: the updated row, or a failure naming what went wrong.
*/
export async function updateListing(
  db: Db,
  listingId: string,
  edit: ListingEdit,
): Promise<AsyncResult<Listing>> {
  const { data, error } = await db
    .from("listings")
    .update(edit)
    .eq("id", listingId)
    .select(LISTING_COLUMNS);

  if (error) return fail(toMessage(error));

  return requireRows(data as unknown as Listing[], "Your edits didn't save.");
}

/** How many photos one listing may carry. A product rule, not a schema one --
 *  `listing_images.position` CHECKs 0 to 7. createListing enforces it, and so
 *  does set_listing_images's `between 1 and 4`: raising it means that too. */
export const MAX_LISTING_PHOTOS = 4;

/*
* Def: saveListingPhotos
* Desc: Makes `photos`, in order, the listing's whole photo set. New photos
* upload first, one at a time like createListing, so a failure there leaves
* the listing untouched; then set_listing_images swaps the rows in one
* transaction. Files are deleted only after it commits, or a failed save
* would leave rows pointing at nothing.
* Return: ok(null), or the sentence to show -- the listing unchanged either way it fails.
*/
export async function saveListingPhotos(
  db: Db,
  sellerId: string,
  listingId: string,
  photos: readonly ListingPhoto[],
): Promise<AsyncResult<null>> {
  if (photos.length === 0 || photos.length > MAX_LISTING_PHOTOS) {
    return fail(`A listing needs between 1 and ${MAX_LISTING_PHOTOS} photos.`);
  }

  const uploaded: string[] = [];
  const payload: Json[] = [];

  for (const photo of photos) {
    if (photo.kind === "kept") {
      payload.push({ id: photo.id });
      continue;
    }

    const result = await uploadNewListingImage(db, sellerId, listingId, photo);
    if (result.data === null) {
      void removeListingImages(db, uploaded);
      return fail(result.error ?? "That photo didn't upload.");
    }

    uploaded.push(result.data.storage_path);
    payload.push(result.data);
  }

  const { data: removed, error } = await db.rpc("set_listing_images", {
    p_listing_id: listingId,
    p_images: payload,
  });

  if (error) {
    void removeListingImages(db, uploaded);
    return fail(toMessage(error));
  }

  void removeListingImages(db, removed ?? []);
  return ok(null);
}

/*
* Def: saveListingEdit
* Desc: The Edit screen's one save: photos, then fields. Not atomic across the
* two -- photos can land and the fields fail -- but updateListing is safe to
* retry, so pressing Save again finishes the job.
* Return: the updated listing row, or the first failure's sentence.
*/
export async function saveListingEdit(
  db: Db,
  sellerId: string,
  listingId: string,
  edit: ListingEdit,
  photos: readonly ListingPhoto[],
): Promise<AsyncResult<Listing>> {
  const saved = await saveListingPhotos(db, sellerId, listingId, photos);
  if (saved.error !== null) return fail(saved.error);

  return updateListing(db, listingId, edit);
}

/*
* Def: createListing
* Desc: Posts a listing: the row, its photos, and the status that makes it
* visible. Four statements, not one, since storage is not transactional --
* the row inserts as a `draft`, hidden from everyone but its owner, and only
* the final UPDATE publishes it, so a failure midway leaves a draft rather
* than a live listing with missing photos. The draft is deliberately NOT
* deleted on failure, or the objects already in the bucket orphan.
* Return: the published listing, or a failure naming what went wrong and
* saying the draft was kept.
*/
export async function createListing(
  db: Db,
  input: TablesInsert<"listings">,
  photos: ImageAsset[],
): Promise<AsyncResult<Listing>> {
  // `status` is forced, not merged from the caller. A caller passing 'active'
  // would publish the row before a single photo had moved.
  const { data: created, error: insertError } = await db
    .from("listings")
    .insert({ ...input, status: "draft" })
    .select("id")
    .single();

  // An INSERT refused by WITH CHECK does raise 42501, so checking `error` is
  // enough here. Updates and deletes are the silent ones.
  if (insertError) return fail(toMessage(insertError));

  const listingId = created.id;
  const uploaded: UploadedRow[] = [];

  // Sequential, not Promise.all: a phone on campus wifi uploading four photos
  // at once is how you get four timeouts instead of one failure. Stopping at
  // the first also keeps positions contiguous — a gap would leave a listing
  // whose cover is position 1, and `listing_summaries` only reads position 0.
  for (const [position, asset] of photos.slice(0, MAX_LISTING_PHOTOS).entries()) {
    const result = await uploadListingImage(
      db,
      input.seller_id,
      listingId,
      position,
      asset,
    );

    if (result.data === null) {
      // Record the ones that did land, so the draft is coherent and the objects
      // already in the bucket are referenced rather than orphaned.
      await attachImages(db, listingId, uploaded);
      return fail(`${result.error} Your listing was saved as a draft.`);
    }

    uploaded.push(result.data);
  }

  const attached = await attachImages(db, listingId, uploaded);
  if (attached.error !== null) {
    return fail(`${attached.error} Your listing was saved as a draft.`);
  }

  // The publish. `.select()` is not decoration: an UPDATE filtered out by a
  // USING clause matches zero rows and reports NO error, so the row count is
  // the only evidence the listing actually went live.
  const { data, error } = await db
    .from("listings")
    .update({ status: "active" })
    .eq("id", listingId)
    .select(LISTING_COLUMNS);

  if (error) return fail(toMessage(error));

  return requireRows(
    data as unknown as Listing[],
    "Your listing was saved as a draft, but couldn't be published.",
  );
}

/** One uploaded photo, as {@link attachImages} needs it. */
type UploadedRow = { storage_path: string; position: number; width: number; height: number };

/*
* Def: attachImages
* Desc: Writes the `listing_images` rows for photos that reached the bucket.
* Separate from the upload loop because it is called twice -- the happy path,
* and once an upload fails partway -- and a listing with no photos must not
* cost a round trip.
* Return: ok(null), including for an empty list.
*/
async function attachImages(
  db: Db,
  listingId: string,
  images: UploadedRow[],
): Promise<AsyncResult<null>> {
  if (images.length === 0) return ok(null);

  const { error } = await db
    .from("listing_images")
    .insert(images.map((image) => ({ ...image, listing_id: listingId })));

  if (error) return fail(toMessage(error));
  return ok(null);
}
