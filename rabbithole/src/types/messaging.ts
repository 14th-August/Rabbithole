/*
 * Date: 2026-11-15
 * Messaging types: Conversation, Message, MessagePreview, and the composed
 * ConversationSummary (inbox row). Restores the file deleted in the
 * 2026-10-18 scale-down, now that conversations/messages have a screen.
*/

import type { ListingStatus } from "./listing";
import type { ProfilePreview } from "./profile";

/** A row of `conversations` -- the write shape. Screens read
 *  {@link ConversationSummary} instead; this exists for the parts that touch
 *  the table directly (sending, marking read). */
export interface Conversation {
  id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;

  /** Maintained by the `touch_conversation()` trigger on every new message.
   *  The inbox's sort key -- not `created_at`, which never moves. */
  last_message_at: string;

  /** Set by the blocking trigger or order logic, never by a client write.
   *  Once set, `enforce_message_allowed()` refuses new messages into this
   *  thread -- history stays readable, the conversation does not. */
  closed_at: string | null;

  /** Each side's "yes" to the handoff banner, written only by
   *  confirm_item_handoff(). The listing is sold once both are set. */
  seller_sold_at: string | null;
  buyer_received_at: string | null;

  /** When the second party sent their first message, stamped by a trigger.
   *  The handoff question waits for it; confirm_item_handoff refuses before. */
  both_messaged_at: string | null;

  created_at: string;
}

/** What a message attachment is. Mirrors the `message_media_kind` enum. */
export type MessageMediaKind = "image" | "video";

/** A row of `messages`. */
export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;

  /**
   * Whichever of `conversations.buyer_id`/`seller_id` is NOT `sender_id`.
   * Set by the `set_message_recipient()` trigger, never by a client write --
   * it isn't in `sendMessage`'s insert payload. Denormalized purely so the
   * inbox can subscribe to one Realtime channel filtered on this column
   * directly, instead of inferring "a message arrived" from the
   * `conversations.last_message_at` side effect two hops away.
   */
  recipient_id: string;

  /** May be empty when the message carries media -- a caption is optional
   *  then. Text-only messages always have one. */
  body: string;

  /** Storage object path in the private `message-media` bucket, or null for
   *  a text-only message. Read through a signed URL, never publicUrl. */
  media_path: string | null;
  /** Set exactly when `media_path` is -- a CHECK keeps the two together. */
  media_kind: MessageMediaKind | null;
  /** Pixel size, so the bubble reserves the right box before the image loads. */
  media_width: number | null;
  media_height: number | null;
  /** Videos only. */
  media_duration_ms: number | null;

  created_at: string;

  /**
   * Null until the recipient opens the thread. Only ever written by the
   * `mark_conversation_read()` RPC, never a client UPDATE. Meaningful only as
   * "has the OTHER party read this" -- on a message the viewer sent, it drives
   * the "Seen" indicator; on a message the viewer received, it is never shown.
   */
  read_at: string | null;

  /** Set by edit_message() -- the bubble shows "Edited". */
  edited_at: string | null;

  /** Set by remove_message(). The row stays with an empty body and renders
   *  as "Message removed"; the original is archived for moderation. */
  deleted_at: string | null;
}

/** The last message as embedded in {@link ConversationSummary}. `read_at` is
 *  deliberately omitted -- the inbox row never needs it, only `has_unread` does. */
export type MessagePreview = Pick<
  Message,
  "id" | "sender_id" | "body" | "media_kind" | "deleted_at" | "created_at"
>;

/** What the Messages inbox renders -- a forward declaration of the
 *  `conversation_summaries` view, the same relationship {@link ListingSummary}
 *  in listing.ts has to `listing_summaries`. */
export interface ConversationSummary extends Conversation {
  /** Whichever of buyer/seller the viewer is NOT. */
  other_party: ProfilePreview;

  listing_title: string;

  /** The listing's own status -- `sold` with this thread's handoff incomplete
   *  means it sold through another buyer's thread. */
  listing_status: ListingStatus;

  /** `null` for a conversation with no messages yet -- a real, seeded case. */
  last_message: MessagePreview | null;

  /** Whether a message from the OTHER party is unread. Per-viewer, the same
   *  reason `ListingSummary.is_saved` is -- not a property of the row itself. */
  has_unread: boolean;

  /** Whether the viewer muted this thread -- messages still arrive, no
   *  notification rows are written for them. Per-viewer, like `has_unread`. */
  is_muted: boolean;
}

/** Why a user is being reported. Mirrors the `report_reason` enum. */
export type ReportReason =
  | "prohibited_item"
  | "academic_dishonesty"
  | "scam_or_fraud"
  | "counterfeit"
  | "harassment"
  | "spam"
  | "other";
