/*
 * Date: 2026-11-16
 * ListingDetailSheet: the centered popup a feed card taps through to.
 * Used by Discover, Saved, Uploads, and the conversation screen's "See details".
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import {
  formatCampus,
  formatCondition,
  formatPaymentMethods,
  formatPrice,
} from "@/lib/utils";
import type { ListingDetail } from "@/types";

/** Page background. The card's own content area, against the dimmed feed. */
const SURFACE_PAGE = "#F7F8FA";
/** Card white. The card's own surface, matching FilterSheet's. */
const SURFACE_CARD = "#FFFFFF";
/** Sunken fill. The no-photo placeholder and the tag chips. */
const SURFACE_SUNKEN = "#EFF1F5";
/** Primary text. Titles, values, the seller's username. */
const TEXT_PRIMARY = "#12161D";
/** Secondary text. The description. */
const TEXT_SECONDARY = "#4C5566";
/** Tertiary text. Row labels. */
const TEXT_TERTIARY = "#6B7688";
/** Placeholder grey. The no-photo glyph, matching ListingCard's own. */
const PLACEHOLDER = "#9AA4B4";

/** Darkened brand blue. Message Seller while held -- the same value the tab
 *  bar's own selected state uses. */
const BRAND_SELECTED = "#023b8b";

/** What {@link ListingDetailSheet} needs from the Discover screen. */
export interface ListingDetailSheetProps {
  /** `null` = nothing selected, or dismissed. Drives the card's `visible`. */
  listingId: string | null;
  detail: ListingDetail | null;
  isLoading: boolean;
  error: string | null;

  /** Resolved via `publicUrl` by the screen -- a component reaching for the
   *  client is a screen wearing the wrong hat, the same reason ListingCard's
   *  own `imageUrl` is resolved by its caller. */
  imageUrls: string[];

  /** Hides "Message Seller" when the viewer is their own listing's seller. */
  viewerId: string | null;

  onDismiss: () => void;

  /** Omitted by the conversation screen -- the viewer is already in the
   *  thread -- and the button does not render. */
  onMessageSeller?: () => void;
  isSendingMessage?: boolean;
  messageError?: string | null;

  /** Owner actions -- Uploads passes these; Discover and Saved never do, so
   *  nothing below renders for either of them. Shown instead of Message
   *  Seller, the same `isOwnListing` split that already hides it. */
  onEdit?: () => void;
  onRenew?: () => void;
  isRenewing?: boolean;
  onRemove?: () => void;
  isRemoving?: boolean;
  ownerActionError?: string | null;
}

/*
* Def: ListingDetailSheet
* Desc: A centered, margined card over a dimmed backdrop -- plain `Modal`,
* the same pattern FilterSheet already uses, not `@gorhom/bottom-sheet`.
* That library is built for a sheet flush to the bottom edge, full width,
* and cost three separate confirmed bugs on this stack (a portal that
* wouldn't mount, a backdrop tap that never registered on web, a sheet
* stranded mid-close on a navigation push) for exactly that shape -- a
* margined, centered card doesn't need any of it, and a plain Modal's
* `visible` prop has no equivalent stuck-animation state to strand.
* Return: the popup.
*/
export function ListingDetailSheet({
  listingId,
  detail,
  isLoading,
  error,
  imageUrls,
  viewerId,
  onDismiss,
  onMessageSeller,
  isSendingMessage = false,
  messageError = null,
  onEdit,
  onRenew,
  isRenewing = false,
  onRemove,
  isRemoving = false,
  ownerActionError = null,
}: ListingDetailSheetProps) {
  const isOwnListing = viewerId !== null && detail !== null && viewerId === detail.seller.id;

  return (
    <Modal
      visible={listingId !== null}
      transparent
      animationType="slide"
      // Android hardware back dismisses the card, not the screen.
      onRequestClose={onDismiss}
    >
      <View style={styles.overlay}>
        {/* The backdrop is the dismiss target. Full-bleed and behind the card
            in paint order, so a tap on the card reaches the card and a tap
            anywhere else reaches this. BlurView for the blur itself; the
            Pressable inside it carries the tap rather than needing a second
            overlapping view. */}
        <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          />
        </BlurView>

        <View style={styles.card}>
          <ScrollView
            style={styles.content}
            contentContainerStyle={styles.contentContainer}
            showsVerticalScrollIndicator={false}
          >
            {isLoading ? <LoadingState /> : null}

            {!isLoading && error !== null ? <ErrorState message={error} /> : null}

            {!isLoading && error === null && detail !== null ? (
              <>
                <Text style={styles.title}>{detail.title}</Text>

                <ImageGallery imageUrls={imageUrls} />

                {/* Each column is a locked flex:1 third -- the only way the
                    middle one lands exactly centered regardless of how wide
                    its neighbours are, and the only way a long username wraps
                    onto a second line instead of pushing into them. */}
                <View style={styles.sellerConditionPriceRow}>
                  <Text style={styles.sellerUsername}>{detail.seller.username}</Text>
                  <Text style={styles.condition}>{formatCondition(detail.condition)}</Text>
                  <Text style={styles.price}>{formatPrice(detail.price_cents)}</Text>
                </View>

                <Text style={styles.description}>{detail.description}</Text>

                {detail.meetup_spot !== null ? (
                  <View style={styles.section}>
                    <Text style={styles.sectionLabel}>Meetup details</Text>
                    <Text style={styles.meetupName}>{detail.meetup_spot.name}</Text>
                    {detail.meetup_spot.description !== null ? (
                      <Text style={styles.meetupDescription}>
                        {detail.meetup_spot.description}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                <View style={styles.infoRows}>
                  <InfoRow label="Location" value={formatCampus(detail.campus)} />
                  <InfoRow
                    label="Payment method"
                    value={formatPaymentMethods(detail.accepts_cash, detail.accepts_etransfer)}
                  />
                  <InfoRow label="Category" value={detail.category.name} />
                </View>

                {detail.tags.length > 0 ? (
                  <View style={styles.section}>
                    <Text style={styles.sectionLabel}>Tags</Text>
                    <View style={styles.tagRow}>
                      {detail.tags.map((tag) => (
                        <View key={tag.id} style={styles.tagChip}>
                          <Text style={styles.tagLabel}>{tag.name}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {!isOwnListing && onMessageSeller !== undefined ? (
                  <View style={styles.messageSellerBlock}>
                    {messageError !== null ? <FieldError message={messageError} /> : null}
                    <Button
                      label="Message Seller"
                      onPress={onMessageSeller}
                      isPending={isSendingMessage}
                      pressedColor={BRAND_SELECTED}
                    />
                  </View>
                ) : null}

                {isOwnListing ? (
                  <View style={styles.messageSellerBlock}>
                    {ownerActionError !== null ? <FieldError message={ownerActionError} /> : null}
                    <View style={styles.ownerActionRow}>
                      {onEdit !== undefined ? (
                        <Button
                          label="Edit"
                          variant="primary"
                          onPress={onEdit}
                          style={styles.ownerActionButton}
                        />
                      ) : null}

                      {/* Matches renew_listing's own check -- an active listing
                          renews early, an expired one comes back; anything
                          else (draft, reserved, sold, removed) has no button. */}
                      {onRenew !== undefined &&
                      (detail.status === "active" || detail.status === "expired") ? (
                        <Button
                          label="Renew"
                          variant="primary"
                          onPress={onRenew}
                          isPending={isRenewing}
                          style={styles.ownerActionButton}
                        />
                      ) : null}

                      {/* Matches the listing's own edit policy -- a sold or
                          already-removed listing has nothing left to delist. */}
                      {onRemove !== undefined &&
                      (detail.status === "draft" ||
                        detail.status === "active" ||
                        detail.status === "reserved") ? (
                        <Button
                          label="Remove"
                          variant="primary"
                          onPress={onRemove}
                          isPending={isRemoving}
                          style={styles.ownerActionButton}
                        />
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/*
* Def: ImageGallery
* Desc: A horizontal scroller over the listing's photos, or the same no-photo
* glyph treatment ListingCard already uses when there are none.
* Return: the gallery.
*/
function ImageGallery({ imageUrls }: { imageUrls: string[] }) {
  if (imageUrls.length === 0) {
    return (
      <View style={styles.noPhoto} accessibilityRole="image" accessibilityLabel="No photo">
        <Ionicons name="image-outline" size={32} color={styles.noPhotoGlyph.color} />
      </View>
    );
  }

  // Centered rather than inside the horizontal scroller below: a lone image
  // left-anchored in a wide card reads as a layout accident, and there's
  // nothing to scroll to.
  if (imageUrls.length === 1) {
    return (
      <View style={styles.singlePhoto}>
        <Image source={{ uri: imageUrls[0] }} style={styles.galleryImage} contentFit="cover" />
      </View>
    );
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.galleryContent}
    >
      {imageUrls.map((url) => (
        <Image key={url} source={{ uri: url }} style={styles.galleryImage} contentFit="cover" />
      ))}
    </ScrollView>
  );
}

/** One label/value row, for location/payment/category. */
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function LoadingState() {
  return (
    <View style={styles.state} accessibilityState={{ busy: true }}>
      <Text style={styles.stateText}>Loading…</Text>
    </View>
  );
}

function ErrorState({ message }: { message: string }) {
  return (
    <View style={styles.state}>
      <FieldError message={message} />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "center",
    // Not "center": that sizes the card to its own content width instead of
    // stretching it, which is what lets marginHorizontal below actually
    // shrink it from the full width rather than being added on top of it.
  },
  card: {
    marginHorizontal: 20,
    maxHeight: "80%",
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: SURFACE_CARD,
  },
  content: {
    backgroundColor: SURFACE_PAGE,
  },
  contentContainer: {
    // More room from the card's own edges than the sections get from each
    // other -- the edge is the card's shape, the gap between sections below
    // is their rhythm, and the two aren't the same knob.
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 32,
    gap: 12,
  },
  state: {
    alignItems: "center",
    paddingVertical: 32,
  },
  stateText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_600SemiBold",
    letterSpacing: -0.2,
    color: TEXT_PRIMARY,
  },
  noPhoto: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: SURFACE_SUNKEN,
  },
  noPhotoGlyph: {
    color: PLACEHOLDER,
  },
  singlePhoto: {
    alignItems: "center",
  },
  galleryContent: {
    gap: 8,
  },
  galleryImage: {
    width: 240,
    height: 240,
    borderRadius: 14,
    backgroundColor: SURFACE_SUNKEN,
  },
  sellerConditionPriceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  condition: {
    flex: 1,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  price: {
    flex: 1,
    textAlign: "right",
    fontSize: 20,
    lineHeight: 26,
    fontFamily: "Figtree_700Bold",
    color: TEXT_PRIMARY,
  },
  description: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  section: {
    gap: 2,
  },
  sectionLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_TERTIARY,
  },
  meetupName: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  meetupDescription: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  infoRows: {
    gap: 8,
  },
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  infoLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  infoValue: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  tagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tagChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: SURFACE_SUNKEN,
  },
  tagLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  sellerUsername: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_500Medium",
    color: TEXT_PRIMARY,
  },
  messageSellerBlock: {
    gap: 4,
  },
  ownerActionRow: {
    flexDirection: "row",
    gap: 12,
  },
  ownerActionButton: {
    // `primary`'s own width: "100%" sizes to the flex item's own content box,
    // which three in one row never agree on -- flex's implicit flexBasis: 0%
    // is what actually wins the three into even thirds.
    flex: 1,
  },
});
