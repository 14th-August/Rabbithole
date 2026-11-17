/*
 * Date: 2026-11-16
 * ListingDetailSheet: the bottom sheet a feed card taps through to.
 * Used by src/app/(tabs)/index.tsx.
*/

import BottomSheet, {
  BottomSheetBackdrop,
  BottomSheetScrollView,
  useBottomSheet,
  type BottomSheetBackdropProps,
} from "@gorhom/bottom-sheet";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { runOnJS, useAnimatedReaction } from "react-native-reanimated";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import {
  formatCampus,
  formatCondition,
  formatPaymentMethods,
  formatPrice,
} from "@/lib/utils";
import type { ListingDetail } from "@/types";

/** Page background. The sheet's own content area, against the dimmed feed. */
const SURFACE_PAGE = "#F7F8FA";
/** Card white. The sheet's handle area, matching FilterSheet's own surface. */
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

/** The one snap point this sheet opens to -- a fraction of the screen,
 *  matching the instinct behind FilterSheet's own `maxHeight: 360`, not an
 *  attempt to fit content exactly. See the file-level note on why this is a
 *  fixed snap point rather than dynamic sizing. */
const SNAP_POINTS = ["75%"];

/** What {@link ListingDetailSheet} needs from the Discover screen. */
export interface ListingDetailSheetProps {
  /** `null` = nothing selected, or dismissed. Drives the sheet's `index`. */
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
  onMessageSeller: () => void;
  isSendingMessage: boolean;
  messageError: string | null;
}

/*
* Def: ListingDetailSheet
* Desc: Opens (snaps to index 0) when `listingId` goes non-null, closes
* (index -1) when it goes back to null -- either from the screen or from the
* sheet's own swipe-down/backdrop-tap (`onClose`, wired back to the screen so
* both paths clear the same state).
*
* This uses the always-mounted `BottomSheet`, controlled by `index`, rather
* than the portal-based `BottomSheetModal` controlled by `.present()`/
* `.dismiss()`. `BottomSheetModal` is the more natural fit for a sheet opened
* from an arbitrary list item, and was the first thing tried here -- but on
* this exact stack (@gorhom/bottom-sheet 5.2.14, React 19, RN new
* architecture) its portal never mounts any content, a confirmed open
* upstream bug, not something in this codebase. `BottomSheet` sidesteps the
* portal entirely. Fixed `SNAP_POINTS` rather than `enableDynamicSizing` for
* the same reason: dynamic sizing was the other half of that same bug report.
* Return: the bottom sheet.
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
  isSendingMessage,
  messageError,
}: ListingDetailSheetProps) {
  const sheetRef = useRef<BottomSheet>(null);

  const isOwnListing = viewerId !== null && detail !== null && viewerId === detail.seller.id;

  return (
    <BottomSheet
      ref={sheetRef}
      index={listingId === null ? -1 : 0}
      snapPoints={SNAP_POINTS}
      enablePanDownToClose
      onClose={onDismiss}
      backdropComponent={DismissibleBackdrop}
      backgroundStyle={styles.sheetBackground}
      handleIndicatorStyle={styles.handleIndicator}
    >
      <BottomSheetScrollView style={styles.content} contentContainerStyle={styles.contentContainer}>
        {isLoading ? <LoadingState /> : null}

        {!isLoading && error !== null ? <ErrorState message={error} /> : null}

        {!isLoading && error === null && detail !== null ? (
          <>
            <Text style={styles.title}>{detail.title}</Text>

            <ImageGallery imageUrls={imageUrls} />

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
                  <Text style={styles.meetupDescription}>{detail.meetup_spot.description}</Text>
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
              <View style={styles.tagRow}>
                {detail.tags.map((tag) => (
                  <View key={tag.id} style={styles.tagChip}>
                    <Text style={styles.tagLabel}>{tag.name}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {!isOwnListing ? (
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
          </>
        ) : null}
      </BottomSheetScrollView>
    </BottomSheet>
  );
}

/*
* Def: DismissibleBackdrop
* Desc: `BottomSheetBackdrop`'s own tap detection runs through
* react-native-gesture-handler's `GestureDetector`, whose web support for
* that path doesn't fire -- so `pressBehavior="close"` alone never dismissed
* on web. This keeps the library's backdrop only for its opacity animation
* (`pressBehavior="none"`) and detects the tap itself with a plain
* `Pressable`, which works the same on every platform. Declared at module
* scope, not nested in `ListingDetailSheet`, and closing over nothing from
* it -- `close()` comes from the sheet's own `useBottomSheet()` context, the
* same source the library's default backdrop reads it from. A nested
* declaration would get a new identity every time `ListingDetailSheet`
* re-renders, remounting this component (and resetting `isTappable`, and
* interrupting the animation) mid-dismiss.
* Return: the tappable, animated backdrop.
*/
function DismissibleBackdrop({ animatedIndex, animatedPosition }: BottomSheetBackdropProps) {
  const { close } = useBottomSheet();
  const [isTappable, setIsTappable] = useState(false);

  useAnimatedReaction(
    () => animatedIndex.value > -1,
    (shouldAllow, previous) => {
      if (shouldAllow === previous) return;
      runOnJS(setIsTappable)(shouldAllow);
    },
  );

  return (
    <Pressable
      style={StyleSheet.absoluteFill}
      pointerEvents={isTappable ? "auto" : "none"}
      onPress={isTappable ? () => close() : undefined}
      accessibilityRole="button"
      accessibilityLabel="Dismiss"
    >
      <BottomSheetBackdrop
        animatedIndex={animatedIndex}
        animatedPosition={animatedPosition}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.4}
        pressBehavior="none"
        // The wrapping Pressable above already carries the "Dismiss" button
        // role and label. This library view defaults its own role to
        // "button" too -- react-native-web renders that as a literal
        // <button> regardless of `accessible`, so left at the default this
        // nests a second <button> inside the first and breaks hydration,
        // the same way SaveButton nested in ListingCard once did. "none"
        // has no forced tag, so the wrapper stays correctly nested either way.
        accessibilityRole="none"
      />
    </Pressable>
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
  sheetBackground: {
    backgroundColor: SURFACE_CARD,
  },
  handleIndicator: {
    backgroundColor: SURFACE_SUNKEN,
  },
  content: {
    backgroundColor: SURFACE_PAGE,
  },
  contentContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 32,
    gap: 16,
  },
  state: {
    alignItems: "center",
    paddingVertical: 32,
  },
  stateText: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    color: TEXT_SECONDARY,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "600",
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
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 8,
  },
  condition: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
    color: TEXT_PRIMARY,
  },
  price: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "700",
    color: TEXT_PRIMARY,
  },
  description: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    color: TEXT_SECONDARY,
  },
  section: {
    gap: 2,
  },
  sectionLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    color: TEXT_TERTIARY,
  },
  meetupName: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
    color: TEXT_PRIMARY,
  },
  meetupDescription: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "400",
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
    fontWeight: "400",
    color: TEXT_TERTIARY,
  },
  infoValue: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "600",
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
    fontWeight: "400",
    color: TEXT_SECONDARY,
  },
  sellerUsername: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "500",
    color: TEXT_PRIMARY,
  },
  messageSellerBlock: {
    gap: 4,
  },
});
