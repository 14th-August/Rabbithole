# Schema

The picture and the access rules. Column detail lives in
`src/types/database.ts`. Read from the local stack on **2026-12-11**.

**13 tables · 5 views · 26 foreign keys**, plus `private.reports` (written only
by `submit_report` / `report_and_block`, readable by nobody).

## Entity relationships

```mermaid
erDiagram
    profiles ||--o{ listings : "sells"
    profiles ||--o{ reviews : "writes / receives"
    profiles ||--o{ saved_listings : "saves"
    profiles ||--o{ conversations : "buyer / seller"
    profiles ||--o{ messages : "sends / receives"
    profiles ||--o{ blocks : "blocks"
    profiles ||--o{ user_devices : "signs in on"
    profiles ||--o{ notifications : "receives / acts"
    profiles ||--o{ conversation_mutes : "mutes"
    profiles ||--o{ message_media_cleanup : "cleans up"

    categories ||--o{ categories : "parent of (unused)"
    categories ||--o{ listings : "primary"

    listings ||--o{ listing_images : "photos"
    listings ||--o{ saved_listings : "saved as"
    listings ||--o{ conversations : "about"

    conversations ||--o{ messages : "contains"
    conversations ||--o{ conversation_mutes : "muted by"
    conversations ||--o{ notifications : "about"
    conversations ||--o{ reviews : "sale rated by"
```

## Views

| View | Use |
| --- | --- |
| `listing_summaries` | The feed: seller, primary image, `is_saved`. |
| `listing_detail` | One listing's overlay. |
| `conversation_summaries` | The inbox: other party, last message, `has_unread`, `is_muted`. Hides threads with users the viewer blocked. |
| `my_profile` | The caller's own row. |
| `public_profiles` | Anyone's public fields. |

`listing_*` and `conversation_summaries` are `security_invoker`; the two
profile views are definer views (that is what hides `last_active_at`). **Every
view is SELECT-only** -- a definer view over one table is auto-updatable, and a
write grant on it writes past RLS. Views report every column nullable; narrow with
`viewRow` / `viewRows`. **Never `select *` from `profiles`** — column grants
split it, and the statement is refused.

## Storage

| Bucket | Access |
| --- | --- |
| `listing-images`, `avatars` | Public read (`getPublicUrl`); owner-only writes. |
| `message-media` | Private, JPEG only for now. Path `<conversation_id>/<file>`. Participants read through `signMessageMedia`; upload only into an open thread; an uploader can delete only media no message points to. |

Removing a listing deletes its threads, so `remove_listing` queues their media
in `message_media_cleanup`; the seller's client deletes those files through the
Storage API (`sweepMessageMediaCleanup`). SQL can't delete storage objects.

## Client-callable functions

`is_username_available` (also anon) · `begin_password_reset` ·
`set_listing_images` · `renew_listing` · `remove_listing` · `confirm_item_handoff` · `undo_item_handoff` · `mark_conversation_read` · `edit_message` · `remove_message` ·
`mark_notifications_read` · `submit_report` · `report_and_block` ·
`register_device` · `delete_my_account` · `is_account_active` · `submit_sale_rating`

Everything else (triggers, `is_blocked_between`, the scheduled sweeps, the VIU
auth hook) is revoked from clients.

## Rules a type can't show

- **Clients write named columns only.** `conversations`, `messages` and
  `listings` have column-level INSERT/UPDATE grants; timestamps, handoff stamps,
  `bumped_at`/`expires_at` and `sold_at` are server-owned. Listings can't be
  deleted by clients -- removal is `remove_listing` only. A new table gets the
  same treatment -- Supabase's default grant is every column.
- **Per-user rate limits** live in `private.rate_limits`, checked by `a0_*`
  BEFORE triggers (messages, new conversations, listings, renewals -- once a
  day per listing and 20 a day per seller -- reports,
  edits, handoff confirms, storage uploads). `report_and_block` always
  blocks, even past the report limit. A refusal is SQLSTATE `PT429`. Auth (sign-up, OTP,
  email) is limited by GoTrue settings, not here.
- **Removing a listing keeps evidence.** Its threads are archived and reports
  on their messages are re-pointed at the sender with a snapshot.
- **Deleting an account is soft.** `delete_my_account` anonymises the profile,
  sets `status = 'deleted'`, removes its live listings, retires the username
  for a year (`private.retired_usernames`) and bans the auth user; messages,
  reviews and reports stay. The client deletes the avatar file first.
- **A sale is rated through `submit_sale_rating` only.** Once both sides
  confirmed the handoff, each rates the other 1-5 once; the review hangs off
  `conversation_id`. Reviews from the retired orders flow are kept with no
  sale link, and still count toward ratings. Clients hold SELECT on `reviews`
  and nothing else.
- **Only an active account acts.** `a1_require_active*` triggers refuse a
  non-active caller's profile and listing edits, message edits, handoff
  confirms, device registration and saves, and refuse messages or new threads
  to a non-active account; storage uploads check it too. Reports and blocks
  stay open.
- **Listing status moves are limited.** A client may go draft → active and
  active ↔ reserved (`a1_guard_status`); removed, expired and sold are set
  only by the server's functions.
- **Writes with side effects are RPCs.** Notifications, reviews and reports
  have no client write path; the functions above own them.
- **A block closes threads.** `apply_block` sets `closed_at`; new messages and
  uploads into a closed thread are refused, and the blocker's message
  notifications from that person are deleted.
- **Edit and remove are soft and archived.** Within 15 minutes of sending;
  removal empties the body and sets `deleted_at` (the row stays), and every
  original goes to `private.message_archive` first. A removed photo can't be
  signed by anyone. Chat media is JPEG-only for now.
- **Sold needs both sides.** `confirm_item_handoff` stamps `seller_sold_at` or
  `buyer_received_at` on the conversation; the listing turns `sold` only once
  both are set. `undo_item_handoff` takes back your own stamp until then. It
  is refused until both have sent a message (`conversations.both_messaged_at`,
  stamped by a trigger).
- **A password reset forces a new password.** `begin_password_reset` sets
  `profiles.must_change_password` (read through `my_profile` only) for a fresh
  recovery sign-in; a trigger on `auth.users` clears it when the password
  changes. The app shows only Change Password until then.
- **Three distinct reporters → one `account_review` notice** to the reported
  account, actor-less so reporters stay anonymous. Dismissed reports don't count.
- **The feed filters `status` itself** — the listings policy admits sold and
  expired. Sort on `bumped_at`, never `created_at`.
- **A write blocked by RLS reports no error** — zero rows is the only sign.
  `requireWrite` checks it.
- **Categories are flat.** Textbooks has no subjects (folded in by
  `20261207170000`); `parent_category_id` stays but is unused. There are no tags.
- **Money is integer cents; time is an ISO string.**

## Keeping this true

After a migration, regenerate and diff types from `rabbithole/` (never the repo
root):

```sh
npx supabase gen types typescript --local > src/types/database.ts
```

A migration that adds a table or foreign key updates the diagram in the same
change.
