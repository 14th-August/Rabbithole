/*
 * Date: 2026-12-10
 * Rating the other side of a completed sale: submitSaleRating, getMySaleRating.
 * Used by src/app/conversation/[id].tsx and its RatingSheet.
*/

import type { AsyncResult } from "@/lib/hooks";
import type { Db } from "@/lib/supabase";

import { fail, ok, toMessage } from "./errors";

/** submit_sale_rating's refusals, by hint. */
const RATING_REFUSALS: Record<string, string> = {
  already_rated: "You've already rated this sale.",
  sale_incomplete: "You can rate them once you've both confirmed the sale.",
  rating_range: "Pick from one to five stars.",
  account_inactive: "This account is no longer active.",
};

/*
* Def: submitSaleRating
* Desc: Rates the other party of a sale both sides confirmed, 1 to 5 stars.
* Final: the server holds one rating per person per sale, and the RPC is the
* only way a review is written.
* Return: ok(null) once recorded, or a failure sentence.
*/
export async function submitSaleRating(
  db: Db,
  conversationId: string,
  rating: number,
): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("submit_sale_rating", {
    p_conversation_id: conversationId,
    p_rating: rating,
  });

  if (error) return fail(RATING_REFUSALS[error.hint ?? ""] ?? toMessage(error));
  return ok(null);
}

/*
* Def: getMySaleRating
* Desc: The stars the viewer gave on this conversation's sale, if any.
* Return: the rating, `null` when they haven't rated, or a failure sentence.
*/
export async function getMySaleRating(
  db: Db,
  conversationId: string,
  viewerId: string,
): Promise<AsyncResult<number | null>> {
  const { data, error } = await db
    .from("reviews")
    .select("rating")
    .eq("conversation_id", conversationId)
    .eq("reviewer_id", viewerId)
    .maybeSingle();

  if (error) return fail(toMessage(error));
  return ok(data?.rating ?? null);
}
