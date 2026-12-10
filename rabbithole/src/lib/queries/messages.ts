/*
 * Date: 2026-11-15
 * Reading and writing messages: getMessages, sendMessage, sendMediaMessage,
 * markConversationRead.
 * Used by useThread and src/app/conversation/[id].tsx.
*/

import type { AsyncResult } from "@/lib/hooks";
import type { Db } from "@/lib/supabase";
import type { Message } from "@/types";

import { fail, ok, requireRows, toMessage } from "./errors";
import {
  messageMediaPath,
  removeMessageMedia,
  uploadMessageMedia,
  type MediaAsset,
} from "./storage";

/** The columns of `messages` {@link Message} declares. Named rather than
 *  `*` so a future column added to the table does not silently widen every
 *  row this file returns. */
// One literal, not concatenated: supabase-js types the select from the
// string's literal type, and `+` widens it to plain `string`.
const MESSAGE_COLUMNS =
  "id, conversation_id, sender_id, recipient_id, body, created_at, read_at, media_path, media_kind, media_width, media_height, media_duration_ms, edited_at, deleted_at";

/** How many of a thread's most recent messages open with it. Not real
 *  pagination yet -- older ones are not reachable -- but the newest always
 *  show. `messages_thread_idx (conversation_id, created_at)` serves the
 *  backward scan, and is what a keyset "load older" page would use. */
export const MESSAGES_PAGE_SIZE = 50;

/*
* Def: getMessages
* Desc: A thread's newest MESSAGES_PAGE_SIZE messages, returned oldest first --
* the order a chat renders in. Fetched newest-first and reversed: ascending
* plus a limit returned the OLDEST 50, so a long thread opened without its
* latest messages and realtime appended after a gap. RLS restricts this to
* conversations the caller is a party to.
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
    .order("created_at", { ascending: false })
    // Same-millisecond sends need a stable order across the reverse.
    .order("id", { ascending: false })
    .limit(MESSAGES_PAGE_SIZE);

  if (error) return fail(toMessage(error));
  return ok(((data ?? []) as Message[]).reverse());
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
* Def: sendMediaMessage
* Desc: Uploads the attachment, then inserts the message that points at it --
* upload first because a message has no draft state: the moment the row
* exists, Realtime has delivered it, and a bubble pointing at a file still
* uploading would show broken. If the insert is then refused (the thread
* closed meanwhile), the upload is removed so nothing is left orphaned.
* Return: the written row, or a failure naming why it didn't send.
*/
export async function sendMediaMessage(
  db: Db,
  conversationId: string,
  senderId: string,
  asset: MediaAsset,
  onProgress?: (fraction: number) => void,
): Promise<AsyncResult<Message>> {
  const path = messageMediaPath(conversationId, asset);

  const upload = await uploadMessageMedia(db, path, asset, onProgress);
  if (upload.error !== null) return fail(upload.error);

  const { data, error } = await db
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      // Overwritten by set_message_recipient(); see sendMessage.
      recipient_id: senderId,
      media_path: path,
      media_kind: asset.kind,
      media_width: asset.width,
      media_height: asset.height,
      media_duration_ms: asset.durationMs,
    })
    .select(MESSAGE_COLUMNS);

  if (error) {
    await removeMessageMedia(db, path);
    return fail(toMessage(error));
  }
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

/** Sentences for edit_message / remove_message refusals, keyed by the HINT
 *  they raise -- the errcode alone would read as a form error. */
const CHANGE_REFUSALS: Record<string, string> = {
  not_yours: "You can only change your own messages.",
  removed: "This message was already removed.",
  not_editable: "Photos can't be edited -- remove it instead.",
  too_late: "You can only edit or remove a message for 15 minutes after sending it.",
  thread_closed: "This conversation is closed.",
  invalid_body: "A message needs between 1 and 2000 characters.",
};

/*
* Def: editMessage
* Desc: Replaces the text of the viewer's own message via edit_message, which
* archives the original and stamps edited_at. Text only, within 15 minutes.
* Return: ok(null), or a failure sentence.
*/
export async function editMessage(db: Db, messageId: string, body: string): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("edit_message", { p_message_id: messageId, p_body: body });

  if (error) return fail(CHANGE_REFUSALS[error.hint ?? ""] ?? toMessage(error));
  return ok(null);
}

/*
* Def: removeMessage
* Desc: Removes the viewer's own message via remove_message: the row stays as
* "Message removed" for both people, the original goes to a private archive.
* Return: ok(null), or a failure sentence.
*/
export async function removeMessage(db: Db, messageId: string): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("remove_message", { p_message_id: messageId });

  if (error) return fail(CHANGE_REFUSALS[error.hint ?? ""] ?? toMessage(error));
  return ok(null);
}
