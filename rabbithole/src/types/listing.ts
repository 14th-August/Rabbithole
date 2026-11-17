/*
 * Date: 2026-10-18
 * Listing types: Listing, Category, ListingImage, MeetupSpot, SavedListing,
 * and the composed ListingSummary (feed) and ListingDetail (detail screen).
 * Used by Discover, Saved and create.tsx.
*/

import type { Campus, ProfilePreview } from "./profile";

/** Seller-declared physical condition. A closed union, not free text, so the
 *  filter UI, badge colours and the CHECK constraint all agree. */
export type ListingCondition = "new" | "like_new" | "good" | "fair" | "poor";

/** Lifecycle of a listing. `reserved` has an automatic writer: accepting an
 *  order sets it, cancelling or expiring puts it back to `active`. `expired`
 *  is not terminal -- `renew_listing()` brings it back. */
export type ListingStatus =
  | "draft"
  | "active"
  | "reserved"
  | "sold"
  | "removed"
  | "expired";

/**
 * How a seller will take payment. Off-platform in v1 — the app never touches
 * money, it only records what the two people agreed to use.
 */
export type PaymentMethod = "cash" | "etransfer";

/**
 * An administered, safe, public place to hand an item over.
 *
 * Curated rather than free text because the whole safety value is in the place
 * being somewhere other people are. Retired spots keep `is_active: false` rather
 * than being deleted, because past orders still point at them.
 */
export interface MeetupSpot {
  id: string;
  campus: Campus;
  name: string;
  description: string | null;
  is_active: boolean;
}

/** A node in the category tree. `parent_category_id === null` marks a top level. */
export interface Category {
  id: string;
  parent_category_id: string | null;
  /** URL-safe, stable. Safe to hardcode in code; `name` is not. */
  slug: string;
  name: string;

  /**
   * Display order within a level, ascending.
   *
   * The Discover category bar is primary navigation, not a filter — leaving the
   * order to the planner puts Course Supplies wherever it likes, and
   * alphabetical would be an accident rather than a decision.
   */
  position: number;
}

/** A row of `tags`. User-minted, free-form within the slug-like CHECK --
 *  just id and name, mirroring the table exactly. */
export interface Tag {
  id: string;
  name: string;
}

export interface ListingImage {
  id: string;
  listing_id: string;
  /** Storage object path, not a URL. */
  storage_path: string;
  /** 0-based display order, 0-7. Position 0 is the cover image; the cap is 8. */
  position: number;

  /**
   * Pixel dimensions, known before upload, so a card can reserve the right box
   * instead of reflowing the grid when the image lands — user photos run from
   * dorm snapshots to product shots, so the ratio is never predictable.
   * `null` for rows uploaded before dimensions were captured.
   */
  width: number | null;
  height: number | null;
}

/** A row of `listings` -- the write shape a create/edit form produces.
 *  Screens generally read one of the composed types below instead. */
export interface Listing {
  id: string;
  seller_id: string;

  /** The primary category, and the one the Discover drill-down filters on. */
  category_id: string;

  /** Optional, and must be an active spot on the same `campus`. */
  default_meetup_spot_id: string | null;

  title: string;
  description: string;

  /**
   * Integer cents, CAD. Never a float — 0.1 + 0.2 problems in a price field are
   * indefensible, and v2 hands this straight to Stripe, which also takes integer
   * cents. `0` legitimately means free, not unpriced.
   */
  price_cents: number;

  condition: ListingCondition;
  status: ListingStatus;

  /**
   * Free text like "Bldg 300 lobby". Distinct from `default_meetup_spot_id`: the
   * spot is where a handoff gets booked, the hint is what the seller adds on top.
   */
  pickup_hint: string | null;

  /**
   * Required. The feed is browsed by campus, so a listing without one would be
   * invisible rather than universal.
   */
  campus: Campus;

  /** Whether the seller invites offers. v1 negotiates in chat; there is no offers table. */
  is_negotiable: boolean;

  /** At least one is always true, enforced by a CHECK — otherwise nobody can buy it. */
  accepts_cash: boolean;
  accepts_etransfer: boolean;

  created_at: string;

  /**
   * The feed's sort key, and the reason it is not `created_at`. Renewing moves
   * this to now, lifting the listing without claiming it was posted today;
   * `created_at` stays the honest posted date.
   */
  bumped_at: string;

  /**
   * 30 days from posting or last renewal. Expiry is what keeps a campus
   * marketplace from filling with items that sold over the summer.
   */
  expires_at: string;

  /**
   * Last edit, maintained by trigger. Distinct from `created_at` because edits
   * are real: "posted 3d ago" on a listing whose price changed an hour ago is a
   * lie the buyer acts on.
   */
  updated_at: string;

  /** Set when `status` becomes `sold`; `null` otherwise. */
  sold_at: string | null;
}

/** A row of `saved_listings` -- one user's bookmark, keyed by the pair so
 *  saving is idempotent. Screens read `is_saved` off the view models below;
 *  this exists for the write path. */
export interface SavedListing {
  user_id: string;
  listing_id: string;
  created_at: string;
}

/** What a feed card needs, and nothing more -- a forward declaration of a
 *  Postgres view. Every field beyond the base row is a join or aggregate the
 *  feed query pays for, so this doubles as Discover's cost sheet. */
export interface ListingSummary extends Omit<Listing, "default_meetup_spot_id"> {
  seller: ProfilePreview;

  /**
   * The resolved spot, not its id — which is why `default_meetup_spot_id` is
   * omitted above. Pickup feasibility is a first-class signal: a buyer needs to
   * know a couch is on another campus before messaging, and an id cannot say so.
   *
   * `null` for the many listings with no spot set.
   */
  meetup_spot: Pick<MeetupSpot, "id" | "name"> | null;

  /** The `position: 0` image, or `null` for listings with no photos at all. */
  primary_image: ListingImage | null;
  /** Total image count, so the card can show "1/4" without fetching the rest. */
  image_count: number;
  /** Whether the VIEWING user has saved this. Per-viewer, so not globally cacheable. */
  is_saved: boolean;
}

/** Everything the listing detail overlay renders -- a forward declaration of
 *  the `listing_detail` view, the same relationship `ListingSummary` has to
 *  `listing_summaries`. */
export interface ListingDetail extends Omit<Listing, "default_meetup_spot_id"> {
  seller: ProfilePreview;
  category: Category;

  /**
   * The resolved spot, not its id -- `default_meetup_spot_id` is omitted
   * above for the same reason `ListingSummary` omits it. The full shape,
   * not `ListingSummary`'s `Pick<id, name>`: the detail overlay shows the
   * spot's `description` too, which the feed card never does.
   *
   * `null` for the many listings with no spot set.
   */
  meetup_spot: MeetupSpot | null;

  /** Every photo, ordered by `position` ascending. Empty array for a
   *  listing with no photos. */
  images: ListingImage[];
  /** Every tag attached to the listing, ordered by name. Empty array for an
   *  untagged listing. */
  tags: Tag[];
  is_saved: boolean;
}
