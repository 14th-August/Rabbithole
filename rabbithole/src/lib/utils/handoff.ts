/*
 * Date: 2026-12-10
 * handoffStage: which step of "Have you sold / received this item?" a thread is at.
 * Used by src/app/conversation/[id].tsx and src/components/HandoffBanner.tsx.
*/

import type { Conversation, ListingStatus } from "@/types";

/** Where a thread's handoff stands, from the viewer's side. */
export type HandoffStage =
  /** Nothing to show: the thread is closed, the listing expired, or the two
   *  haven't both sent a message yet. */
  | "none"
  /** Neither side has confirmed. */
  | "ask"
  /** The other side confirmed; the viewer hasn't. */
  | "theyConfirmed"
  /** The viewer confirmed; the other side hasn't. */
  | "waiting"
  /** Both confirmed -- this thread is where the item sold. */
  | "done"
  /** The listing sold, but through another buyer's thread. */
  | "soldElsewhere";

/** The fields the stage is read from. */
export type HandoffFacts = Pick<Conversation, "seller_sold_at" | "buyer_received_at" | "closed_at"> & {
  listing_status: ListingStatus;
  /** Both parties have sent at least one message. */
  both_messaged: boolean;
};

/*
* Def: handoffStage
* Desc: Reads the two confirmations and the listing's status. Order matters:
* both confirmed beats everything (a sold listing whose sale was this thread
* is "done", not "elsewhere"); a closed thread, a dead listing, or a thread
* only one side has written in asks nothing -- the server refuses it too.
* Return: the stage.
*/
export function handoffStage(facts: HandoffFacts, isSeller: boolean): HandoffStage {
  const mine = isSeller ? facts.seller_sold_at : facts.buyer_received_at;
  const theirs = isSeller ? facts.buyer_received_at : facts.seller_sold_at;

  if (mine !== null && theirs !== null) return "done";
  if (facts.listing_status === "sold") return "soldElsewhere";
  if (facts.closed_at !== null) return "none";
  if (facts.listing_status !== "active" && facts.listing_status !== "reserved") return "none";
  if (!facts.both_messaged) return "none";
  if (mine !== null) return "waiting";
  if (theirs !== null) return "theyConfirmed";
  return "ask";
}
