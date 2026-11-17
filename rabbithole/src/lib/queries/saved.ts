/*
 * Date: 2026-11-03
 * Reading and writing saved_listings -- the Discover heart and the Saved tab.
 * Used by useSaveToggle and by src/app/(tabs)/saved.tsx.
*/

import type { AsyncResult } from "@/lib/hooks";
import type { Db } from "@/lib/supabase";
import type { ListingSummary } from "@/types";

import { fail, ok, requireWrite, toMessage } from "./errors";
import { FEED_PAGE_SIZE, type ListingFeedPage } from "./listings";
import { viewRows } from "./rows";

/*
* Def: getSavedListings
* Desc: One page of the listings this viewer has saved. Needs no join and no
* user id: `is_saved` is computed inside the view from the caller's own
* auth.uid(), which is what `security_invoker = on` on the view buys. `status`
* is filtered here for the same reason the feed filters it -- the SELECT policy
* admits sold and expired rows too.
* Return: the page, or `[]` with no error when nothing is saved.
*/
export async function getSavedListings(
  db: Db,
  page = 0,
): Promise<AsyncResult<ListingFeedPage>> {
  const from = page * FEED_PAGE_SIZE;

  const { data, error } = await db
    .from("listing_summaries")
    .select("*")
    .eq("is_saved", true)
    .eq("status", "active")
    // bumped_at, never created_at -- renewing a listing lifts it without
    // backdating it, and the Saved grid should agree with the feed about order.
    // `id` is the tiebreak that keeps OFFSET paging deterministic.
    .order("bumped_at", { ascending: false })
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
* Def: saveListing
* Desc: Bookmarks a listing for one user. `upsert` rather than `insert` so a
* double tap resolves at the database in one round trip instead of a
* read-then-branch with a race in it -- the composite primary key is what makes
* that work, and it is why this never raises 23505. `user_id` has no column
* default, so the caller supplies it.
* Return: ok(null) on success.
*/
export async function saveListing(
  db: Db,
  userId: string,
  listingId: string,
): Promise<AsyncResult<null>> {
  const { error } = await db
    .from("saved_listings")
    .upsert(
      { user_id: userId, listing_id: listingId },
      { onConflict: "user_id,listing_id" },
    );

  if (error) return fail(toMessage(error));
  return ok(null);
}

/*
* Def: unsaveListing
* Desc: Removes a bookmark. The `.select()` is load-bearing, not decoration:
* saved_listings carries a single `for all` policy whose USING clause makes
* another user's row invisible rather than forbidden, so a delete it filters out
* matches zero rows and comes back `{ data: [], error: null }`. Without the row
* check this reports success having changed nothing.
* Return: ok(null) only when a row was actually deleted.
*/
export async function unsaveListing(
  db: Db,
  listingId: string,
): Promise<AsyncResult<null>> {
  const { data, error } = await db
    .from("saved_listings")
    .delete()
    .eq("listing_id", listingId)
    .select();

  if (error) return fail(toMessage(error));
  return requireWrite(data, "That listing wasn't saved.");
}
