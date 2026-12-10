/*
 * Date: 2026-12-09
 * ListingDetailSheet: the centered popup a feed card taps through to.
 * Used by Discover, Saved, Uploads, and the conversation screen's "See details".
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { BlurView } from "expo-blur";
import { Image } from "expo-image";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import {
  formatCampus,
  formatCondition,
  formatListingStatus,
  formatPaymentMethods,
  formatPrice,
} from "@/lib/utils";
import type { ListingDetail } from "@/types";

/** Card white. The card's own surface, matching FilterSheet's. */
const SURFACE_CARD = "#FFFFFF";
/** Sunken fill. The no-photo placeholder. */
const SURFACE_SUNKEN = "#EFF1F5";
/** Primary text. Titles, values, the seller's username. */
const TEXT_PRIMARY = "#12161D";
/** Secondary text. The loading line and the avatar initial. */
const TEXT_SECONDARY = "#4C5566";
/** Tertiary text. Row labels, the Description heading and its text. */
const TEXT_TERTIARY = "#6B7688";
/** Placeholder grey. The no-photo glyph, matching ListingCard's own. */
const PLACEHOLDER = "#9AA4B4";
/** Hairline. The inactive photo dots. */
const HAIRLINE = "#E2E6ED";

/** Darkened brand blue, the back arrow's. The card's outline, the close
 *  glyph, the active photo dot, and Message Seller while held. */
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

  /** The seller's avatar, resolved the same way; `null` shows their initial. */
  sellerAvatarUrl: string | null;

  /** Hides "Message Seller" when the viewer is their own listing's seller. */
  viewerId: string | null;

  onDismiss: () => void;

  /** Omitted by the conversation screen -- the viewer is already in the
   *  thread -- and the button does not render. */
  onMessageSeller?: () => void;

  /** Opens the seller's profile. Omitted, the seller row is plain text. */
  onSeeSeller?: () => void;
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
* Desc: A centered, margined card over a blurred backdrop -- plain `Modal`,
* the same pattern FilterSheet uses (@gorhom/bottom-sheet cost three confirmed
* bugs on this stack for a shape this card doesn't need). Per the card
* wireframe: the close button, title, photos and seller row stay put, only the
* details between the two rules scroll, and the action footer stays put too.
* Return: the popup.
*/
export function ListingDetailSheet({
  listingId,
  detail,
  isLoading,
  error,
  imageUrls,
  sellerAvatarUrl,
  viewerId,
  onDismiss,
  onMessageSeller,
  onSeeSeller,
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
  const isReady = !isLoading && error === null && detail !== null;

  const showMessageSeller = isReady && !isOwnListing && onMessageSeller !== undefined;
  const showOwnerActions = isReady && isOwnListing;

  // Matches renew_listing's own check -- an active listing renews early, an
  // expired one comes back.
  const isRenewable = detail?.status === "active" || detail?.status === "expired";
  // Matches the listing's edit policy -- a sold or already-removed listing has
  // nothing left to delist.
  const isRemovable =
    detail?.status === "draft" || detail?.status === "active" || detail?.status === "reserved";
  const showRenew = onRenew !== undefined && isRenewable;
  const showRemove = onRemove !== undefined && isRemovable;

  return (
    <Modal
      visible={listingId !== null}
      transparent
      animationType="slide"
      // Android hardware back dismisses the card, not the screen.
      onRequestClose={onDismiss}
    >
      <View style={styles.overlay}>
        {/* The backdrop is the dismiss target. Behind the card in paint order,
            so a tap on the card reaches the card and anywhere else reaches this. */}
        <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          />
        </BlurView>

        <View style={styles.card}>
          {/* Always rendered, loading and error included, so the card can
              always be closed from inside it. */}
          <View style={styles.header}>
            <Pressable
              onPress={onDismiss}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={styles.close}
            >
              <Ionicons name="close" size={24} color={styles.closeGlyph.color} />
            </Pressable>
            {isReady ? (
              <Text numberOfLines={2} style={styles.title}>
                {detail.title}
              </Text>
            ) : null}
          </View>

          {isReady ? (
            <>
              <ImageGallery imageUrls={imageUrls} />

              <View style={styles.sellerRow}>
                {/* The avatar and name together are the target -- a bigger
                    one than the name alone, and the price stays out of it. */}
                <Pressable
                  onPress={onSeeSeller}
                  disabled={onSeeSeller === undefined}
                  accessibilityRole={onSeeSeller !== undefined ? "link" : undefined}
                  accessibilityLabel={
                    onSeeSeller !== undefined
                      ? `View ${detail.seller.username}'s profile`
                      : detail.seller.username
                  }
                  style={styles.seller}
                >
                  <SellerAvatar url={sellerAvatarUrl} username={detail.seller.username} />
                  <Text
                    numberOfLines={1}
                    style={[styles.sellerUsername, onSeeSeller !== undefined ? styles.sellerLink : null]}
                  >
                    {detail.seller.username}
                  </Text>
                  {/* Says "this opens something" without leaning on colour. */}
                  {onSeeSeller !== undefined ? (
                    <Ionicons name="chevron-forward" size={16} color={styles.sellerLink.color} />
                  ) : null}
                </Pressable>
                <Text style={styles.price}>{formatPrice(detail.price_cents)}</Text>
              </View>
            </>
          ) : null}

          <ScrollView
            style={styles.details}
            contentContainerStyle={styles.detailsContent}
            showsVerticalScrollIndicator={false}
          >
            {isLoading ? <LoadingState /> : null}

            {!isLoading && error !== null ? <ErrorState message={error} /> : null}

            {isReady ? (
              <>
                <View style={styles.infoRows}>
                  <InfoRow label="Status" value={formatListingStatus(detail.status)} />
                  <InfoRow label="Condition" value={formatCondition(detail.condition)} />
                  <InfoRow label="Location" value={formatCampus(detail.campus)} />
                  <InfoRow
                    label="Payment method"
                    value={formatPaymentMethods(detail.accepts_cash, detail.accepts_etransfer)}
                  />
                  <InfoRow label="Category" value={detail.category.name} />
                </View>

                {/* Last: the one free-text block, and where a seller says the
                    meetup details -- the spot no longer gets its own section. */}
                <View style={styles.section}>
                  <Text style={styles.sectionLabel}>Description</Text>
                  <Text style={styles.description}>{detail.description}</Text>
                </View>
              </>
            ) : null}
          </ScrollView>

          {showMessageSeller ? (
            <View style={styles.footer}>
              {messageError !== null ? <FieldError message={messageError} /> : null}
              <Button
                label="Message Seller"
                onPress={onMessageSeller}
                isPending={isSendingMessage}
                pressedColor={BRAND_SELECTED}
              />
            </View>
          ) : null}

          {showOwnerActions ? (
            <View style={styles.footer}>
              {ownerActionError !== null ? <FieldError message={ownerActionError} /> : null}
              {/* Edit filled and full width, the two lesser actions outlined
                  and paired beneath it: three in one row left each label
                  cramped, three stacked took half the sheet. */}
              <View style={styles.ownerActions}>
                {onEdit !== undefined ? (
                  <Button label="Edit" variant="primary" onPress={onEdit} />
                ) : null}

                {showRenew || showRemove ? (
                  <View style={styles.ownerActionsRow}>
                    {onRenew !== undefined && isRenewable ? (
                      <Button
                        label="Renew"
                        variant="outline"
                        onPress={onRenew}
                        isPending={isRenewing}
                        style={styles.ownerAction}
                      />
                    ) : null}

                    {onRemove !== undefined && isRemovable ? (
                      <Button
                        label="Remove"
                        variant="outline"
                        destructive
                        onPress={onRemove}
                        isPending={isRemoving}
                        style={styles.ownerAction}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

/*
* Def: ImageGallery
* Desc: The photos, one full-width page at a time, swiped sideways, with dots
* when there is more than one. The width is measured rather than assumed, so
* each page is exactly the card's content width and paging lands centred.
* Return: the gallery, or the no-photo glyph when there are none.
*/
function ImageGallery({ imageUrls }: { imageUrls: string[] }) {
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);

  if (imageUrls.length === 0) {
    return (
      <View style={styles.gallery}>
        <View style={styles.noPhoto} accessibilityRole="image" accessibilityLabel="No photo">
          <Ionicons name="image-outline" size={32} color={styles.noPhotoGlyph.color} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.gallery}>
      {/* Measured here, inside the gallery's padding: measuring the padded
          outer view made every page 48pt wider than the window it pages in,
          so each swipe stopped partway into the next photo. */}
      <View
        style={styles.galleryFrame}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      >
        {width > 0 ? (
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEnabled={imageUrls.length > 1}
            onMomentumScrollEnd={(event) =>
              setPage(Math.round(event.nativeEvent.contentOffset.x / width))
            }
            // Web has no momentum event; this keeps its dots in step.
            onScroll={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / width))}
            scrollEventThrottle={100}
          >
            {imageUrls.map((url) => (
              <Image
                key={url}
                source={{ uri: url }}
                // Inline: the measured width, a runtime value.
                style={[styles.galleryImage, { width }]}
                contentFit="cover"
              />
            ))}
          </ScrollView>
        ) : null}
      </View>

      {imageUrls.length > 1 ? (
        <View
          style={styles.dots}
          accessible
          accessibilityLabel={`Photo ${page + 1} of ${imageUrls.length}`}
        >
          {imageUrls.map((url, index) => (
            <View key={url} style={[styles.dot, index === page ? styles.dotActive : null]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/*
* Def: SellerAvatar
* Desc: The seller's photo in a small disc, or their initial when there is none
* or it fails to load. Keyed on the failed URL, as MessageBox's is, so a new
* photo gets a fresh try.
* Return: the disc.
*/
function SellerAvatar({ url, username }: { url: string | null; username: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = url !== null && url !== failedUrl;

  return (
    <View style={styles.avatar} accessible={false}>
      {showPhoto ? (
        <Image
          source={{ uri: url }}
          style={styles.avatarImage}
          contentFit="cover"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <Text style={styles.avatarInitial}>{username.charAt(0).toUpperCase()}</Text>
      )}
    </View>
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
    // Not alignItems "center": that sizes the card to its content instead of
    // stretching it, so marginHorizontal could no longer shrink it.
  },
  card: {
    marginHorizontal: 20,
    maxHeight: "80%",
    borderRadius: 20,
    // A hairline: one physical pixel, the thinnest outline the screen draws.
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BRAND_SELECTED,
    overflow: "hidden",
    backgroundColor: SURFACE_CARD,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 8,
    paddingHorizontal: 12,
    paddingBottom: 8,
    minHeight: 60,
  },
  close: {
    // The 44pt floor around a 24pt glyph.
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  closeGlyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: BRAND_SELECTED,
  },
  title: {
    flex: 1,
    fontSize: 20,
    lineHeight: 26,
    // The Location value's face, not the headings' serif: a card is content.
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  gallery: {
    paddingHorizontal: 24,
    gap: 8,
  },
  galleryFrame: {
    // Square, clipped to the radius: each page fills it exactly.
    width: "100%",
    aspectRatio: 1,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: SURFACE_SUNKEN,
  },
  galleryImage: {
    // Inline width (the measured frame); square, and `cover` fills it edge
    // to edge, cropping rather than letterboxing.
    aspectRatio: 1,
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
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: HAIRLINE,
  },
  dotActive: {
    // Larger as well as blue, so the current photo never rests on colour alone.
    width: 8,
    height: 8,
    backgroundColor: BRAND_SELECTED,
  },
  sellerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 999,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: SURFACE_SUNKEN,
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  avatarInitial: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_SECONDARY,
  },
  seller: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    // The 44pt floor; the 32pt avatar sets the row's visual height.
    minHeight: 44,
  },
  sellerLink: {
    color: BRAND_SELECTED,
  },
  sellerUsername: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_500Medium",
    color: TEXT_PRIMARY,
  },
  price: {
    // Drops the price 2pt below the row's centre, set by eye on a device to sit
    // level with the username. `alignItems: "baseline"` cannot do it -- the
    // seller box takes its baseline from the avatar, not the name.
    marginTop: 4,
    fontSize: 20,
    lineHeight: 26,
    fontFamily: "Figtree_700Bold",
    color: TEXT_PRIMARY,
  },
  details: {
    // Shrinks first when the card hits its 80% cap: only this region scrolls.
    flexShrink: 1,
  },
  detailsContent: {
    paddingHorizontal: 24,
    paddingVertical: 16,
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
  description: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    // The same grey as the Status and Category labels above it.
    color: TEXT_TERTIARY,
  },
  section: {
    gap: 4,
  },
  sectionLabel: {
    // Matches infoLabel: semibold read darker than the labels above.
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  infoRows: {
    gap: 8,
  },
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  infoLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  infoValue: {
    flexShrink: 1,
    textAlign: "right",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  footer: {
    gap: 4,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
  },
  ownerActions: {
    gap: 8,
  },
  ownerActionsRow: {
    flexDirection: "row",
    gap: 8,
  },
  ownerAction: {
    // Halves the row, or fills it when the other action does not apply.
    flex: 1,
  },
});
