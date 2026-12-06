/*
 * Date: 2026-10-18
 * Profile types: Campus, AccountStatus, PublicProfile, MyProfile, ProfilePreview.
 * Mirror two Postgres VIEWS, not the `profiles` table -- column grants split
 * public signals, owner-only preferences, and server-written counters.
*/

/** VIU's teaching locations. Here rather than in `listing.ts` since it is a
 *  property of a person first. UNVERIFIED against VIU's real campus list. */
export type Campus = "nanaimo" | "cowichan" | "powell_river" | "parksville_qualicum";

/** Account standing. `deleted` is an anonymised tombstone, not a removed row
 *  -- orders and reviews outlive the account. */
export type AccountStatus = "active" | "suspended" | "banned" | "deleted";

/** A row of `public_profiles` -- a user as other students see them. No email
 *  and no real name, since a VIU address every signed-in user could read
 *  would publish the campus directory. */
export interface PublicProfile {
  id: string;
  username: string;

  bio: string | null;
  campus: Campus | null;

  /** Storage object path, not a URL. Resolve through Supabase Storage at render. */
  avatar_path: string | null;

  /**
   * `null` for two reasons — never active, or active but hidden. The view
   * resolves `show_last_active` on the way out, so a caller cannot tell which
   * and must not try: "last seen" simply does not render.
   */
  last_active_at: string | null;

  /** `false` means the Follow button renders unavailable, not an error on tap. */
  allow_follows: boolean;

  /** Completed orders as the seller. Server-written; clients cannot raise it. */
  completed_sales: number;

  /**
   * 0-1, not a percentage, so nobody has to remember the scale. `null` means too
   * few conversations to say — which is NOT 0%, the same distinction
   * `rating_avg` makes, for the same reason.
   */
  response_rate: number | null;
  median_response_minutes: number | null;

  /**
   * Generated in Postgres from `rating_sum / rating_count`. `null` means no
   * reviews yet — NOT a rating of 0, and the UI must render it differently
   * ("New seller", not "0.0 stars").
   */
  rating_avg: number | null;

  /**
   * Always rendered beside `rating_avg`. "5.0" from one review is technically
   * true and materially misleading.
   */
  rating_count: number;

  status: AccountStatus;

  /**
   * When the `@my.viu.ca` address was last confirmed, or `null` if never. A
   * timestamp rather than a boolean because VIU addresses expire at graduation,
   * and "how stale is this" is a question a boolean cannot answer.
   */
  viu_verified_at: string | null;

  created_at: string;
}

/** A row of `my_profile` -- the signed-in user's own, extending
 *  {@link PublicProfile} with the fields column grants withhold from
 *  everyone else. Only ever the caller's own row, via the view's
 *  `auth.uid()` WHERE. */
export interface MyProfile extends PublicProfile {
  /** Whether `last_active_at` is exposed to others. Editable in Settings. */
  show_last_active: boolean;

  /**
   * Push preferences. Per-account, unlike follow alerts, which are per-follow
   * (`follows.notify`) because following twelve sellers and wanting alerts from
   * two is the normal case.
   */
  notify_messages: boolean;
  notify_orders: boolean;
  notify_new_listings: boolean;
  notify_listing_expiry: boolean;

  updated_at: string;
}

/** The slice of a profile needed to render a seller beside a listing. `Pick`
 *  on purpose: a compiler-checked statement of what the feed costs to join,
 *  so widening it is a visible decision rather than fields drifting. */
export type ProfilePreview = Pick<
  PublicProfile,
  "id" | "username" | "avatar_path" | "rating_avg" | "rating_count"
>;
