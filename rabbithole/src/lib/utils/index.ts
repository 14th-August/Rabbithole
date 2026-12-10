/*
 * Date: 2026-11-15
 * Barrel for the pure helpers: listing validation, the display formatters,
 * message grouping, and the handoff stage.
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

export { handoffStage, type HandoffFacts, type HandoffStage } from "./handoff";

export { groupMessages, type MessageGroup } from "./messageGrouping";

export { presenceOf, type Presence } from "./presence";

export { MAX_SEARCH_TOKENS, priceRangeForToken, searchTokens } from "./search";

export {
  MESSAGE_EDIT_WINDOW_MS,
  canChangeMessage,
  canEditMessage,
  isOwnLiveMessage,
} from "./messageActions";

export {
  validateListing,
  parsePriceToCents,
  clampPriceInput,
  type ListingDraft,
  type ListingFieldName,
  type ListingProblem,
} from "./valid_posts";
