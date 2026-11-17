/*
 * Date: 2026-11-16
 * Reading and starting conversations: getConversations, getConversation,
 * openConversation.
 * Used by useConversationsFeed, src/app/(tabs)/messages.tsx,
 * src/app/conversation/[id].tsx, and the listing detail overlay's
 * Message Seller button.
*/

import type { AsyncResult } from "@/lib/hooks";
import type { Db } from "@/lib/supabase";
import type { ConversationSummary } from "@/types";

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
* Desc: One conversation, for the thread screen's header -- the other
* party's name/avatar and the listing title. RLS already restricts this to a
* conversation the caller is a party to.
* Return: the row, or a failure when it doesn't exist or isn't the caller's.
*/
export async function getConversation(
  db: Db,
  conversationId: string,
): Promise<AsyncResult<ConversationSummary>> {
  const { data, error } = await db
    .from("conversation_summaries")
    .select("*")
    .eq("id", conversationId)
    .maybeSingle();

  if (error) return fail(toMessage(error));
  if (data === null) return fail("We couldn't find that conversation.");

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
