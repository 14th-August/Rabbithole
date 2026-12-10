/*
 * Date: 2026-11-03
 * ListingCard: one listing in a two-column grid.
 * Used by the Discover feed and the Saved tab.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { SaveButton } from "@/components/SaveButton";
import { formatCampus, formatCondition, formatListingStatus, formatPrice } from "@/lib/utils";
import type { ListingSummary } from "@/types";

/** Card white, against the grey page. */
const SURFACE_CARD = "#FFFFFF";

/** Sunken fill. The media box behind a photo that has not loaded. */
const SURFACE_SUNKEN = "#EFF1F5";

/** The selected blue, the same as the back arrow. The card's outline. */
const BRAND_SELECTED = "#023b8b";

/** Primary text. The title and the price. */
const TEXT_PRIMARY = "#12161D";

/** Tertiary text. The campus line. */
const TEXT_TERTIARY = "#6B7688";

/** Placeholder grey. The no-photo glyph. */
const PLACEHOLDER = "#9AA4B4";

/** What one feed card renders. */
export interface ListingCardProps {
  listing: ListingSummary;

  /** Already resolved from `storage_path`, or `null` for a listing with no photo. */
  imageUrl: string | null;
  cardWidth: number;

  /** Whether the campus line shows. Redundant once the feed is narrowed to one. */
  showCampus: boolean;

  /** Opens the listing detail overlay. The save heart keeps its own,
   *  independent tap target -- React Native's responder negotiation already
   *  gives the innermost Pressable under a touch priority, so a tap on the
   *  heart never reaches this. */
  onPress: () => void;
}

/*
* Def: ListingCard
* Desc: One listing in the grid: its photo under a condition chip and a save
* heart, then the title across the full width with the campus and price sharing
* the line beneath it. Purely presentational -- it takes a resolved URL and a
* save handler rather than reaching for the client.
* Return: the card.
*/
export function ListingCard({
  listing,
  imageUrl,
  cardWidth,
  showCampus,
  onPress,
}: ListingCardProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${listing.title}, ${formatPrice(listing.price_cents)}`}
      style={[styles.card, { width: cardWidth }]}
    >
      <View style={styles.media}>
        {imageUrl === null ? (
          <View
            style={styles.noPhoto}
            accessibilityRole="image"
            accessibilityLabel="No photo"
          >
            <Ionicons name="image-outline" size={28} color={styles.noPhotoGlyph.color} />
          </View>
        ) : (
          <Image
            source={{ uri: imageUrl }}
            style={styles.photo}
            contentFit="cover"
            // Without this a recycled cell shows the previous listing's photo
            // for a frame, which looks exactly like a bad query.
            recyclingKey={listing.id}
            // The title beneath names the item; the photo has no alt text a
            // seller could have written.
            accessible={false}
          />
        )}

        {/* White, not brand blue: blue on a card reads as "selected". White
            stays legible over a dark photo and a bright one alike. */}
        <View style={styles.chip}>
          <Text style={styles.chipLabel}>{formatCondition(listing.condition)}</Text>
        </View>

        {/* Reads the shared save state itself, so the heart stays correct
            without this card being re-rendered through `extraData`. */}
        <SaveButton listing={listing} />
      </View>

      <View style={styles.body}>
        {/* Only ever present on Uploads -- Discover and Saved both filter to
            active listings, so "active" itself never needs a badge here. */}
        {listing.status !== "active" ? (
          <View style={styles.statusBadge}>
            <Text style={styles.statusLabel}>{formatListingStatus(listing.status)}</Text>
          </View>
        ) : null}

        {/* The whole width is the title's. Two lines, then it ellipsizes --
            the seed's 151-character nursing bundle would otherwise run to
            eight and inflate its row, which numColumns sizes to its tallest. */}
        <Text numberOfLines={2} style={styles.cardTitle}>
          {listing.title}
        </Text>

        <View style={styles.metaLine}>
          {showCampus ? (
            <Text numberOfLines={1} style={styles.campus}>
              {formatCampus(listing.campus)}
            </Text>
          ) : null}

          <Text numberOfLines={1} style={styles.price}>
            {formatPrice(listing.price_cents)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // `card`, `media` and `body` are mirrored in FeedSkeleton. They are the
  // shape the skeleton stands in for, so the two have to agree -- styles are
  // file-scoped here on purpose, so that agreement is maintained by hand.
  card: {
    backgroundColor: SURFACE_CARD,
    borderRadius: 14,
    // A hairline: one physical pixel, the thinnest outline the screen draws.
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: BRAND_SELECTED,
    // Clips the photo to the radius.
    overflow: "hidden",
  },
  media: {
    width: "100%",
    // Square rather than the stored ratio: numColumns aligns a row to its
    // tallest card, so varying ratios give ragged rows, not masonry.
    aspectRatio: 1,
    backgroundColor: SURFACE_SUNKEN,
  },
  photo: {
    width: "100%",
    height: "100%",
  },
  noPhoto: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  noPhotoGlyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: PLACEHOLDER,
  },
  chip: {
    position: "absolute",
    top: 8,
    left: 8,
    // The same 28 as the heart opposite it. Both sit at top: 8, so without
    // this the heart hangs 8pt lower than the chip.
    //
    // minHeight rather than height: this wraps text, and a fixed height clips
    // the label once the system font scales up.
    minHeight: 28,
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: SURFACE_CARD,
  },
  chipLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  body: {
    padding: 12,
    gap: 4,
  },
  statusBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: SURFACE_SUNKEN,
  },
  statusLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_TERTIARY,
  },
  cardTitle: {
    // Two lines of 22. A one-line and a two-line title then put the meta row
    // beneath them on the same line across the pair, which is what keeps a
    // row of cards from going ragged.
    minHeight: 44,
    fontSize: 17,
    lineHeight: 22,
    // The campus line's face, not the headings' serif: a card is content.
    fontFamily: "Figtree_400Regular",
    color: TEXT_PRIMARY,
  },
  metaLine: {
    flexDirection: "row",
    // Baseline: campus and price share 13/18, but the price's heavier weight
    // still sits truer on a shared baseline than on centred boxes.
    alignItems: "baseline",
    gap: 8,
  },
  campus: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  price: {
    // Pushed right by the campus line's slack -- and still right when campus
    // is hidden, which space-between could not manage with one child.
    marginLeft: "auto",
    // The campus line's size; the weight and colour still mark it as the price.
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
});
