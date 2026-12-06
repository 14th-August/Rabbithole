/*
 * Date: 2026-11-15
 * useConversationsFeed: the Messages inbox's list and its realtime
 * subscription.
 * Used by src/app/(tabs)/messages.tsx.
*/

import { useEffect, useRef, useState } from "react";

import { getConversations } from "@/lib/queries/conversations";
import type { Db } from "@/lib/supabase";
import type { ConversationSummary, Message } from "@/types";

/*
* Def: What useConversationsFeed hands back to the inbox screen.
* Desc: items/isLoading/error, and refresh for the one gap realtime cannot
* cover -- see refresh's own doc below.
* Return: n/a, a type.
*/
export interface ConversationsFeedState {
  items: ConversationSummary[];
  isLoading: boolean;
  error: string | null;

  /**
   * Re-fetches page zero. `mark_conversation_read()` only ever writes to
   * `messages`, never `conversations`, so returning from a thread to the
   * inbox produces no realtime event here at all -- the screen calls this on
   * regaining focus to pick up the cleared unread state.
   */
  refresh: () => void;
}

/** Same ordering `getConversations` asks the database for -- re-sorting
 *  locally after an in-place update has to agree with it, or a row that
 *  just moved to the top would snap back on the next real fetch. */
function byRecency(a: ConversationSummary, b: ConversationSummary): number {
  if (a.last_message_at !== b.last_message_at) {
    return a.last_message_at < b.last_message_at ? 1 : -1;
  }
  return a.id < b.id ? 1 : -1;
}

/*
* Def: useConversationsFeed
* Desc: Fetches page zero of getConversations once, then subscribes to a
* single Realtime channel: `messages` INSERT filtered on
* `recipient_id=eq.<viewerId>` -- every message addressed to this viewer,
* directly, via the column `set_message_recipient()` denormalizes at insert
* time. Realtime filters are single-column equality only, so without that
* column the only available signal would have been two `conversations`
* channels (buyer_id, seller_id) reacting to the last_message_at side
* effect -- correct, but a second hop behind the message itself.
*
* An incoming message updates its conversation in place (has_unread: true,
* last_message, last_message_at, re-sorted to the top) rather than
* triggering a refetch, so the row goes bold as soon as the event arrives
* instead of waiting on a second round trip. A conversation not already in
* `items` (outside this pass's scope -- no new-conversation UI exists yet)
* falls back to a full refetch instead of silently dropping the message --
* deduplicated against itself, so two messages landing microseconds apart
* for the same new conversation trigger one refetch, not two overlapping ones.
* Return: a ConversationsFeedState for the inbox to render.
*/
export function useConversationsFeed(db: Db, viewerId: string | null): ConversationsFeedState {
  const [items, setItems] = useState<ConversationSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Bumped by refresh() or the "conversation not in items yet" fallback;
  // its value is never read, only used to re-trigger the fetch effect below.
  const [tick, setTick] = useState(0);

  // Guards the fallback below from itself: two messages landing microseconds
  // apart for the same not-yet-loaded conversation would otherwise bump
  // `tick` twice and start a second fetch while the first is still in
  // flight, and the two can resolve into a visibly inconsistent render. One
  // fetch always returns every current conversation, so a second is
  // redundant, not just wasteful.
  const isFetchingNewConversation = useRef(false);

  useEffect(() => {
    if (viewerId === null) return;

    let active = true;
    setIsLoading(true);
    setError(null);

    getConversations(db, 0).then((result) => {
      isFetchingNewConversation.current = false;

      if (!active) return;

      setIsLoading(false);

      if (result.error !== null) {
        setError(result.error);
        return;
      }

      setItems(result.data?.items ?? []);
    });

    return () => {
      active = false;
    };
    // `tick` is read only to re-run this fetch; db/viewerId identify it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, viewerId, tick]);

  useEffect(() => {
    if (viewerId === null) return;

    const channel = db
      .channel(`messages:recipient:${viewerId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `recipient_id=eq.${viewerId}`,
        },
        (payload) => {
          const incoming = payload.new as Message;

          setItems((previous) => {
            const index = previous.findIndex((item) => item.id === incoming.conversation_id);

            // Not in the loaded page -- fall back to a real fetch rather
            // than dropping a conversation the inbox doesn't know about yet.
            // Skipped if one is already in flight: it will pick up this
            // message too, since it refetches every conversation, not just one.
            if (index === -1) {
              if (!isFetchingNewConversation.current) {
                isFetchingNewConversation.current = true;
                setTick((n) => n + 1);
              }
              return previous;
            }

            const updated: ConversationSummary = {
              ...previous[index]!,
              last_message_at: incoming.created_at,
              has_unread: true,
              last_message: {
                id: incoming.id,
                sender_id: incoming.sender_id,
                body: incoming.body,
                media_kind: incoming.media_kind,
                deleted_at: incoming.deleted_at,
                created_at: incoming.created_at,
              },
            };

            const next = previous.slice();
            next[index] = updated;
            next.sort(byRecency);
            return next;
          });
        },
      )
      .subscribe();

    return () => {
      db.removeChannel(channel);
    };
  }, [db, viewerId]);

  function refresh() {
    setTick((n) => n + 1);
  }

  // No useCallback: reactCompiler is enabled and hand-memoising defeats it.
  return { items, isLoading, error, refresh };
}
