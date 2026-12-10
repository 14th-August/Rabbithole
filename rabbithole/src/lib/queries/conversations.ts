/*
 * Date: 2026-11-16
 * Reading, starting, muting and reporting conversations: getConversations,
 * getConversation, openConversation, muteConversation, unmuteConversation, reportUser.
 * Used by useConversationsFeed, src/app/(tabs)/messages.tsx,
 * src/app/conversation/[id].tsx, and the listing detail overlay's
 * Message Seller button.
*/

import type { AsyncResult } from "@/lib/hooks";
import type { Db } from "@/lib/supabase";
import type { ConversationSummary, ReportReason } from "@/types";

import { fail, ok, toMessage } from "./errors";
import { viewRow, viewRows } from "./rows";

/** Conversations per page. No "load more" UI reads past page zero yet --
 *  every seeded account has at most 3 threads -- but the shape costs nothing
 *  to keep, and matches every other list query in this folder. */
export const CONVERSATIONS_PAGE_SIZE = 20;

/** One page of the inbox. Satisfies `PageOf<ConversationSummary>`
 *  structurally, the same way {@link ListingFeedPage} does. */
export interface ConversationsPage {
  items: ConversationSummary[];
  hasMore: boolean;
}

/*
* Def: getConversations
* Desc: One page of the caller's conversations, freshest activity first.
* Reads `conversation_summaries`, which resolves `other_party`/`has_unread`
* from the caller's own auth.uid() -- no viewer id argument needed, the same
* reason getSavedListings takes none.
* Return: the page, or `[]` with no error when the caller has no threads.
*/
export async function getConversations(
  db: Db,
  page = 0,
): Promise<AsyncResult<ConversationsPage>> {
  const from = page * CONVERSATIONS_PAGE_SIZE;

  const { data, error } = await db
    .from("conversation_summaries")
    .select("*")
    // The inbox's sort key -- touch_conversation() moves this on every new
    // message, so recency reflects activity, not creation order.
    .order("last_message_at", { ascending: false })
    // Tiebreak, matching getListingFeed's reasoning: keeps OFFSET paging
    // deterministic across ties.
    .order("id", { ascending: false })
    .range(from, from + CONVERSATIONS_PAGE_SIZE);

  if (error) return fail(toMessage(error));

  const rows = viewRows<ConversationSummary>(data);
  const hasMore = rows.length > CONVERSATIONS_PAGE_SIZE;

  return ok({
    items: hasMore ? rows.slice(0, CONVERSATIONS_PAGE_SIZE) : rows,
    hasMore,
  });
}

/*
* Def: getConversation
* Desc: One conversation, for the thread screen. A missing row is data, not a
* failure: the thread was deleted with its listing, the viewer blocked the
* other party (the view hides it), or it was never theirs -- none of which a
* retry fixes, unlike a network error.
* Return: the row; null when it isn't there for this viewer; or a failure.
*/
export async function getConversation(
  db: Db,
  conversationId: string,
): Promise<AsyncResult<ConversationSummary | null>> {
  const { data, error } = await db
    .from("conversation_summaries")
    .select("*")
    .eq("id", conversationId)
    .maybeSingle();

  if (error) return fail(toMessage(error));
  if (data === null) return ok(null);

  return ok(viewRow<ConversationSummary>(data));
}

/*
* Def: openConversation
* Desc: Starts, or reopens, the one thread a buyer may have with a seller
* about one listing -- what "Message Seller" calls. `conversations_one_thread_per_buyer`
* unique (listing_id, buyer_id) is what makes this idempotent, and its own
* migration comment says so directly: tapping the button repeatedly reopens
* the same thread rather than spawning duplicates. The upsert is an INSERT
* with `ignoreDuplicates`, never an UPDATE -- `conversations` has no UPDATE
* policy at all, so an upsert that tried to update an existing row on
* conflict would be refused. `buyerId`/`sellerId` are explicit parameters
* rather than read from the session here, matching createListing's own
* convention; the INSERT RLS policy independently re-checks
* `auth.uid() = buyer_id` regardless, so a caller cannot spoof this.
* Return: the conversation's id to navigate to, new or pre-existing alike.
*/
export async function openConversation(
  db: Db,
  listingId: string,
  buyerId: string,
  sellerId: string,
): Promise<AsyncResult<string>> {
  const { error: upsertError } = await db.from("conversations").upsert(
    { listing_id: listingId, buyer_id: buyerId, seller_id: sellerId },
    { onConflict: "listing_id,buyer_id", ignoreDuplicates: true },
  );

  if (upsertError) return fail(toMessage(upsertError));

  const { data, error } = await db
    .from("conversations")
    .select("id")
    .eq("listing_id", listingId)
    .eq("buyer_id", buyerId)
    .single();

  if (error) return fail(toMessage(error));
  return ok(data.id);
}

/*
* Def: muteConversation
* Desc: Inserts the caller's conversation_mutes row. notify_on_message() checks
* for it, so messages keep arriving but stop writing notifications. Upsert
* with ignoreDuplicates so a double tap is not a "That's already there." error.
* Return: ok(null) once muted.
*/
export async function muteConversation(
  db: Db,
  conversationId: string,
  userId: string,
): Promise<AsyncResult<null>> {
  const { error } = await db
    .from("conversation_mutes")
    .upsert(
      { conversation_id: conversationId, user_id: userId },
      { onConflict: "user_id,conversation_id", ignoreDuplicates: true },
    );

  if (error) return fail(toMessage(error));
  return ok(null);
}

/*
* Def: unmuteConversation
* Desc: Deletes the caller's mute row. RLS scopes the DELETE to the caller's
* own rows, so the user filter is a statement of intent, not the guard.
* Return: ok(null) once unmuted, including when it was never muted.
*/
export async function unmuteConversation(
  db: Db,
  conversationId: string,
  userId: string,
): Promise<AsyncResult<null>> {
  const { error } = await db
    .from("conversation_mutes")
    .delete()
    .eq("conversation_id", conversationId)
    .eq("user_id", userId);

  if (error) return fail(toMessage(error));
  return ok(null);
}

/*
* Def: reportUser
* Desc: Calls report_and_block, which files the report and blocks the user in
* one transaction. The block closes every thread between the two, and
* conversation_summaries stops returning them to the caller.
* Return: ok(null) once reported.
*/
export async function reportUser(
  db: Db,
  userId: string,
  reason: ReportReason,
  details: string | null = null,
): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("report_and_block", {
    p_user_id: userId,
    p_reason: reason,
    p_details: details ?? undefined,
  });

  if (error) return fail(toMessage(error));
  return ok(null);
}

/** Sentences for confirm_item_handoff's refusals, keyed by the HINT it
 *  raises -- its errcode alone (check_violation) would read as a form error. */
const HANDOFF_REFUSALS: Record<string, string> = {
  already_sold: "This item has already been sold.",
  listing_unavailable: "This listing is no longer available.",
  thread_closed: "This conversation is closed.",
  not_both_messaged: "You can confirm once you've both sent a message.",
  not_confirmed: "There's nothing to undo.",
};

/*
* Def: confirmItemHandoff
* Desc: Records the viewer's "yes" to the handoff banner -- sold for the
* seller, received for the buyer. The RPC marks the listing sold once both
* sides have confirmed, and notifies the other party.
* Return: ok(null) once recorded, or a failure sentence.
*/
export async function confirmItemHandoff(
  db: Db,
  conversationId: string,
): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("confirm_item_handoff", { p_conversation_id: conversationId });

  if (error) return fail(HANDOFF_REFUSALS[error.hint ?? ""] ?? toMessage(error));
  return ok(null);
}

/*
* Def: undoItemHandoff
* Desc: Takes back the viewer's own sold/received while the other side hasn't
* confirmed, and withdraws the notification it sent. Refused once both sides
* confirmed -- the sale is complete by then.
* Return: ok(null), or a failure sentence.
*/
export async function undoItemHandoff(
  db: Db,
  conversationId: string,
): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("undo_item_handoff", { p_conversation_id: conversationId });

  if (error) return fail(HANDOFF_REFUSALS[error.hint ?? ""] ?? toMessage(error));
  return ok(null);
}
