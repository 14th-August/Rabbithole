/*
 * Date: 2026-11-15
 * Reading and writing messages: getMessages, sendMessage, markConversationRead.
 * Used by useThread and src/app/conversation/[id].tsx.
*/

import type { AsyncResult } from "@/lib/hooks";
import type { Db } from "@/lib/supabase";
import type { Message } from "@/types";

import { fail, ok, requireRows, toMessage } from "./errors";

/** The columns of `messages` {@link Message} declares. Named rather than
 *  `*` so a future column added to the table does not silently widen every
 *  row this file returns. */
const MESSAGE_COLUMNS = "id, conversation_id, sender_id, recipient_id, body, created_at, read_at";

/** A safety cap, not real pagination -- no seeded thread is anywhere close.
 *  `messages_thread_idx (conversation_id, created_at)` is the index a future
 *  keyset page would use once one is needed. */
export const MESSAGES_PAGE_SIZE = 50;

/*
* Def: getMessages
* Desc: A thread's messages, oldest first -- the order a chat renders in.
* RLS already restricts this to conversations the caller is a party to; no
* extra filter is needed here beyond the id.
* Return: the messages, or `[]` with no error for the seeded empty thread.
*/
export async function getMessages(
  db: Db,
  conversationId: string,
): Promise<AsyncResult<Message[]>> {
  const { data, error } = await db
    .from("messages")
    .select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(MESSAGES_PAGE_SIZE);

  if (error) return fail(toMessage(error));
  return ok((data ?? []) as Message[]);
}

/*
* Def: sendMessage
* Desc: Sends one message as the caller. `enforce_message_allowed()` is what
* actually polices a closed or blocked thread -- this is a thin INSERT, not a
* second copy of that check. `.select()` reads back the server-assigned id and
* created_at, which is what lets a caller reconcile an optimistic bubble.
* `body` must already be trimmed: the CHECK constraint validates trimmed
* length but does not rewrite what gets stored.
* Return: the written row, or a failure naming why it didn't send.
*/
export async function sendMessage(
  db: Db,
  conversationId: string,
  senderId: string,
  body: string,
): Promise<AsyncResult<Message>> {
  const { data, error } = await db
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      // Overwritten unconditionally by `set_message_recipient()` before the
      // row is written -- the generated Insert type has no way to know a
      // trigger covers a NOT NULL column with no DEFAULT, so this is here
      // only to satisfy that type, never to be the value that persists.
      recipient_id: senderId,
      body,
    })
    .select(MESSAGE_COLUMNS);

  if (error) return fail(toMessage(error));
  return requireRows(data as unknown as Message[], "That message didn't send.");
}

/*
* Def: markConversationRead
* Desc: Calls the `mark_conversation_read` RPC, which checks the caller is a
* participant and then sets `read_at` on messages they did not send -- the
* only writer of that column. Safe to call on an already-read thread; it just
* flips zero rows.
* Return: how many messages were newly marked read.
*/
export async function markConversationRead(
  db: Db,
  conversationId: string,
): Promise<AsyncResult<number>> {
  const { data, error } = await db.rpc("mark_conversation_read", {
    p_conversation_id: conversationId,
  });

  if (error) return fail(toMessage(error));
  return ok(data ?? 0);
}
