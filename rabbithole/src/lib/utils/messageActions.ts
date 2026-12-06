/*
 * Date: 2026-12-05
 * canChangeMessage / canEditMessage: whether the viewer may edit or remove a message.
 * Used by src/app/conversation/[id].tsx to decide what the long-press sheet offers.
*/

import type { Message } from "@/types";

/** Matches edit_message / remove_message's own 15-minute window. The server
 *  is the authority; this only decides what the sheet offers. */
export const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

/*
* Def: isOwnLiveMessage
* Desc: The viewer's own message, written to the server (a temp id is still
* in flight), and not already removed -- the messages the sheet opens for.
* Return: whether the long-press sheet applies.
*/
export function isOwnLiveMessage(message: Message, viewerId: string | null): boolean {
  return (
    viewerId !== null &&
    message.sender_id === viewerId &&
    message.deleted_at === null &&
    !message.id.startsWith("temp-")
  );
}

/*
* Def: canChangeMessage
* Desc: An own, live message still inside the 15-minute window.
* Return: whether Remove (and, for text, Edit) may be offered.
*/
export function canChangeMessage(message: Message, viewerId: string | null, nowMs: number): boolean {
  return (
    isOwnLiveMessage(message, viewerId) &&
    nowMs - Date.parse(message.created_at) < MESSAGE_EDIT_WINDOW_MS
  );
}

/*
* Def: canEditMessage
* Desc: canChangeMessage, for a text message -- photos can only be removed.
* Return: whether Edit may be offered.
*/
export function canEditMessage(message: Message, viewerId: string | null, nowMs: number): boolean {
  return canChangeMessage(message, viewerId, nowMs) && message.media_path === null && message.media_kind === null;
}
