/*
 * Date: 2026-10-30
 * Create-form checks that run before a listing is worth sending: validateListing,
 * parsePriceToCents, normalizeTag, clampPriceInput.
 * Used by create.tsx, before a round trip is spent.
*/

import type { Campus, ListingCondition } from "@/types";

/** A listing as the Create form holds it, before anything is parsed. `price`
 *  is raw field text, not a number -- "is this even a price" is a question
 *  validateListing answers. */
export interface ListingDraft {
  /** A count, not the photos: this module is pure. */
  photoCount: number;

  title: string;
  condition: ListingCondition | null;

  /** Raw text as typed — `"12.50"`, `"$12.50"`, `"0"`. */
  price: string;

  /** At least one must be true, or nobody can buy the item. */
  acceptsCash: boolean;
  acceptsEtransfer: boolean;

  description: string;

  /** Required: the feed is browsed by campus, so a listing without one would
   *  be invisible rather than universal. */
  campus: Campus | null;

  /** Free text describing where to meet. Optional, and distinct from campus
   *  above it -- that is what the feed filters on, this is extra. */
  pickupHint: string;

  categoryId: string | null;
}

/** Which input a {@link ListingProblem} belongs to, so the screen can mark it. */
export type ListingFieldName =
  | "photos"
  | "title"
  | "condition"
  | "price"
  | "payment"
  | "description"
  | "campus"
  | "pickupHint"
  | "category";

/** One thing wrong with a draft, named and explained. */
export interface ListingProblem {
  field: ListingFieldName;
  /** A sentence to show the user, not a code. */
  message: string;
}

/** Mirrors `char_length(title) between 1 and 200`. */
const TITLE_MAX = 200;

/** Mirrors `char_length(description) <= 4000`. */
const DESCRIPTION_MAX = 4000;

/** Mirrors `char_length(pickup_hint) <= 200`. */
const PICKUP_HINT_MAX = 200;

/** Mirrors `listings_price_within_cap`: $100,000 in cents. A ceiling for
 *  typos, not expensive items -- an unbounded field once produced an $8.8
 *  million listing. Moving it means moving the constraint too. */
const PRICE_MAX_CENTS = 10_000_000;

/** Mirrors the CHECK on `tags.name`. Lowercase is not a style choice: the
 *  CHECK's `~` has no citext overload, so it matches case-sensitively even
 *  though the column itself is case-insensitive. */
const TAG = /^[a-z0-9][a-z0-9-]{0,29}$/;

/*
* Def: validateListing
* Desc: Checks a draft against the same limits the database enforces. Photos
* ARE required here even though the schema allows a photoless listing later --
* that's a storage question, and whether a seller may post without one is a
* separate product question, answered no.
* Return: the FIRST problem, in on-screen order, or null when ready to send.
*/
export function validateListing(draft: ListingDraft): ListingProblem | null {
  // First, because the photo well is the first thing on the form.
  if (draft.photoCount === 0) {
    return { field: "photos", message: "Add at least one photo of your item." };
  }

  if (draft.title.trim() === "") {
    return { field: "title", message: "Give your listing a title." };
  }

  if (draft.title.trim().length > TITLE_MAX) {
    return { field: "title", message: `Titles are limited to ${TITLE_MAX} characters.` };
  }

  if (draft.condition === null) {
    return { field: "condition", message: "Say what condition it's in." };
  }

  // `0` is a price, so this cannot test falsiness — only `null` means the field
  // was empty or unreadable.
  const priceCents = parsePriceToCents(draft.price);

  if (priceCents === null) {
    return { field: "price", message: "Enter a price. Put 0 if you're giving it away." };
  }

  if (priceCents > PRICE_MAX_CENTS) {
    return { field: "price", message: "Listings are capped at $100,000." };
  }

  // Mirrors `listings_accepts_a_payment_method`. Without a payment method the
  // row is refused outright, and the CHECK violation reads as a generic
  // "some of those details aren't valid" by the time it reaches the user.
  if (!draft.acceptsCash && !draft.acceptsEtransfer) {
    return { field: "payment", message: "Pick at least one way to get paid." };
  }

  if (draft.description.length > DESCRIPTION_MAX) {
    return {
      field: "description",
      message: `Descriptions are limited to ${DESCRIPTION_MAX} characters.`,
    };
  }

  if (draft.campus === null) {
    return { field: "campus", message: "Pick the campus you'll hand this over at." };
  }

  if (draft.pickupHint.length > PICKUP_HINT_MAX) {
    return {
      field: "pickupHint",
      message: `Meetup details are limited to ${PICKUP_HINT_MAX} characters.`,
    };
  }

  if (draft.categoryId === null) {
    return { field: "category", message: "Pick a category so people can find it." };
  }

  return null;
}

/*
* Def: parsePriceToCents
* Desc: Reads a typed price back into integer cents. Forgiving about input --
* a leading $, separators and spaces are stripped, since people paste prices.
* Strict after that: digits, optionally one or two decimals.
* Return: cents, or null when the text is not a price. `"0"` parses to `0`, a
* real price meaning free -- only null means "no price given".
*/
export function parsePriceToCents(value: string): number | null {
  const cleaned = value.trim().replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;

  // Split rather than multiply. `19.99 * 100` is 1998.9999999999998 in binary
  // floating point; assembling cents from the digits does not depend on
  // rounding happening to be right.
  const [whole, fraction = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

/*
* Def: normalizeTag
* Desc: Cleans a typed tag into something the database will accept. Forgiving
* first -- trims, lowercases, turns whitespace into hyphens. Strict after:
* anything the CHECK would refuse comes back null rather than mangled.
* Return: the normalised tag, or null when the text cannot become one.
*/
export function normalizeTag(value: string): string | null {
  const tag = value.trim().toLowerCase().replace(/\s+/g, "-");
  return TAG.test(tag) ? tag : null;
}

/*
* Def: clampPriceInput
* Desc: Clamps what a price field accepts, as it is typed -- digits and one
* dot, cut at two decimal places, so a bad price can never be typed in the
* first place rather than refused at submit. A trailing dot survives: "12." is
* a half-typed "12.50", not a mistake.
* Return: the text the field should now hold.
*/
export function clampPriceInput(value: string): string {
  const digitsAndDots = value.replace(/[^0-9.]/g, "");
  const [whole = "", ...rest] = digitsAndDots.split(".");

  // No dot typed yet: nothing else to decide.
  if (rest.length === 0) return whole;

  // Extra dots are joined rather than dropped, so pasting "1.2.3" gives 1.23 —
  // the digits the user meant, in the order they gave them.
  return whole + "." + rest.join("").slice(0, 2);
}
