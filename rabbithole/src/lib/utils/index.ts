/*
 * Date: 2026-11-15
 * Barrel for the pure helpers: listing validation, the display formatters,
 * and message grouping.
 * Used by screens and components; import from "@/lib/utils", not the files in it.
*/

// parsePriceToCents is the inverse of formatPrice but lives next door, because
// it is a validation rule and has the CHECK constraints around it for company.
export {
  formatPrice,
  formatRating,
  formatRelativeTime,
  formatCondition,
  formatCampus,
  formatListingStatus,
  formatDayDivider,
  formatClockTime,
  formatPaymentMethods,
  formatMessagePreview,
  formatDuration,
  type FormattedRating,
} from "./format";

export { groupMessages, type MessageGroup } from "./messageGrouping";

export {
  validateListing,
  parsePriceToCents,
  clampPriceInput,
  normalizeTag,
  type ListingDraft,
  type ListingFieldName,
  type ListingProblem,
} from "./valid_posts";
