/*
 * Date: 2026-12-05
 * Notification types: NotificationKind and Notification (a `notifications` row
 * with its actor embedded). Used by src/lib/queries/notifications.ts and the
 * /notifications screen.
*/

import type { ProfilePreview } from "./profile";

/** What caused the row. Mirrors the `notification_kind` enum. */
export type NotificationKind = "message" | "user_blocked" | "account_review" | "handoff_confirmed";

/** A row of `notifications`, as the list renders it. Written only by
 *  database triggers, never by a client. */
export interface Notification {
  id: string;
  user_id: string;
  kind: NotificationKind;

  /** The sender of a message, or the person blocked. `null` once that
   *  account is gone -- the row outlives it -- and always for
   *  `account_review`, which keeps reporters anonymous. */
  actor: ProfilePreview | null;

  /** Where a tap goes. Set for `message`; always null for `user_blocked`
   *  and `account_review`. */
  conversation_id: string | null;

  /** The message preview, copied at send time. Empty for the other kinds. */
  body: string;

  /** Null until the list is opened -- set by `mark_notifications_read()`. */
  read_at: string | null;

  created_at: string;
}
