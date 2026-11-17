/*
 * Date: 2026-11-03
 * FeedSkeleton: the loading state for a two-column listing grid.
 * Used by the Discover feed and the Saved tab.
*/

import { StyleSheet, View } from "react-native";

const SURFACE_CARD = "#FFFFFF";
const SURFACE_SUNKEN = "#EFF1F5";
const HAIRLINE = "#E2E6ED";

/** What {@link FeedSkeleton} needs to match the grid it stands in for. */
export interface FeedSkeletonProps {
  cardWidth: number;
  inset?: boolean;
}

/*
* Def: FeedSkeleton
* Desc: The loading state, shaped like the grid rather than a centred spinner.
* Four cards in two rows, which is what fits above the fold -- a third row
* would render off-screen and cost code for nothing. Static: the house default
* is no animation. One label for the whole block, so a screen reader hears a
* sentence instead of four empty cards.
* Return: the placeholder grid.
*/
export function FeedSkeleton({ cardWidth, inset = true }: FeedSkeletonProps) {
  return (
    <View
      style={inset ? styles.grid : styles.rows}
      accessible
      accessibilityLabel="Loading listings"
      accessibilityState={{ busy: true }}
    >
      {[0, 1].map((rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {[0, 1].map((columnIndex) => (
            <View
              key={columnIndex}
              style={[styles.card, { width: cardWidth }]}
              accessible={false}
            >
              <View style={styles.media} />
              <View style={styles.body}>
                <View style={styles.bar} />
                <View style={[styles.bar, styles.barShort]} />
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    paddingTop: 8,
    paddingHorizontal: 24,
    gap: 16,
  },
  rows: {
    gap: 16,
  },
  row: {
    flexDirection: "row",
    gap: 16,
  },
  card: {
    backgroundColor: SURFACE_CARD,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: HAIRLINE,
    overflow: "hidden",
  },
  media: {
    width: "100%",
    aspectRatio: 1,
    backgroundColor: SURFACE_SUNKEN,
  },
  body: {
    padding: 12,
    gap: 4,
  },
  bar: {
    height: 14,
    borderRadius: 6,
    backgroundColor: SURFACE_SUNKEN,
  },
  barShort: {
    width: "60%",
  },
});
