/*
 * Date: 2026-12-05
 * Reading notifications: getNotifications, markNotificationsRead.
 * Used by src/app/notifications.tsx.
*/

import type { AsyncResult } from "@/lib/hooks";
import type { Db } from "@/lib/supabase";
import type { Notification } from "@/types";

import { fail, ok, toMessage } from "./errors";
import { viewRows } from "./rows";

/** Rows the list shows. A prototype cap, not paging -- nothing older than
 *  this is reachable yet. */
export const NOTIFICATIONS_LIMIT = 50;

/*
* Def: getNotifications
* Desc: The caller's newest notifications with the actor embedded as a
* ProfilePreview. Embeds through public_profiles, not profiles, so the join
* can't reach a column the profiles grants withhold. RLS scopes the rows to
* the caller, so no user id argument.
* Return: the rows, or `[]` with no error when there are none.
*/
export async function getNotifications(db: Db): Promise<AsyncResult<Notification[]>> {
  const { data, error } = await db
    .from("notifications")
    .select(
      "id, user_id, kind, conversation_id, body, read_at, created_at, " +
        "actor:public_profiles!notifications_actor_id_fkey(id, username, avatar_path, rating_avg, rating_count)",
    )
    .order("created_at", { ascending: false })
    .limit(NOTIFICATIONS_LIMIT);

  if (error) return fail(toMessage(error));
  return ok(viewRows<Notification>(data));
}

/*
* Def: markNotificationsRead
* Desc: Calls mark_notifications_read, which flips every unread row of the
* caller's. An RPC because clients have no UPDATE policy on notifications.
* Return: how many rows were marked.
*/
export async function markNotificationsRead(db: Db): Promise<AsyncResult<number>> {
  const { data, error } = await db.rpc("mark_notifications_read");

  if (error) return fail(toMessage(error));
  return ok(data ?? 0);
}

/*
* Def: getUnreadNotificationCount
* Desc: How many of the caller's notifications are unread -- the bell's badge.
* A head-only count, so no rows cross the wire; RLS scopes it to the caller.
* Return: the count.
*/
export async function getUnreadNotificationCount(db: Db): Promise<AsyncResult<number>> {
  const { count, error } = await db
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);

  if (error) return fail(toMessage(error));
  return ok(count ?? 0);
}
