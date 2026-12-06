/*
 * Date: 2026-11-03
 * SaveButton: the heart over a listing photo, and the only control that writes
 * saved_listings.
 * Used by ListingCard, on the Discover and Saved grids.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { ActivityIndicator, Pressable, StyleSheet } from "react-native";

import { useSaves } from "@/lib/saves";
import type { ListingSummary } from "@/types";

/** Card white. The pill behind the glyph, legible over a dark photo and a bright one alike. */
const SURFACE_CARD = "#FFFFFF";

/** Tertiary text. An unsaved heart. */
const TEXT_TERTIARY = "#6B7688";

/** What {@link SaveButton} needs. The row carries the server's answer. */
export interface SaveButtonProps {
  listing: ListingSummary;
}

/*
* Def: SaveButton
* Desc: A 28pt circle holding a heart, over the top-right of a listing photo.
* Reads the shared save state directly rather than taking it as a prop: the
* grids render through a FlatList, which is a PureComponent, and reactCompiler
* gives their inline renderItem a stable reference -- a prop would need
* `extraData` to reach the cell, while context crosses that boundary by design.
* Return: the pressable heart.
*/
export function SaveButton({ listing }: SaveButtonProps) {
  const saves = useSaves();

  const isSaved = saves.isSaved(listing);
  const isPending = saves.isPending(listing.id);

  return (
    <Pressable
      onPress={() => saves.toggle(listing)}
      // `togglebutton`, not `button`: this is a persistent two-state control,
      // not a momentary action -- and on web, react-native-web renders
      // `accessibilityRole="button"` as a literal <button>. Now that the
      // card itself is a Pressable too (ListingCard's own onPress), two
      // nested `button` roles become two nested <button> elements, which is
      // invalid HTML and broke hydration on web. `togglebutton` has no such
      // forced tag, so this stays correctly nested either way.
      accessibilityRole="togglebutton"
      // Named in both states, and named for what a tap does. The label was
      // previously absent when unsaved, which left the control unreachable.
      accessibilityLabel={isSaved ? "Remove from saved" : "Save listing"}
      // `selected` for a choice, `busy` for work in flight -- `disabled` would
      // announce "unavailable" for a button that is working.
      accessibilityState={{ selected: isSaved, busy: isPending }}
      // 28 plus 8 a side is the 44pt floor, reached without growing the circle.
      // Growing it would break its height parity with the condition chip
      // opposite, which is set to the same 28.
      hitSlop={8}
      style={styles.pill}
    >
      {isPending ? (
        <ActivityIndicator size="small" color={styles.glyph.color} />
      ) : (
        <Ionicons
          name={isSaved ? "heart" : "heart-outline"}
          size={16}
          color={isSaved ? styles.glyphSaved.color : styles.glyph.color}
        />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    position: "absolute",
    top: 8,
    right: 8,
    alignItems: "center",
    justifyContent: "center",
    width: 28,
    height: 28,
    borderRadius: 999,
    backgroundColor: SURFACE_CARD,
  },
  glyph: {
    // Read by the `Ionicons` and `ActivityIndicator` `color` props, not applied
    // as a style -- one home for the value either way.
    color: TEXT_TERTIARY,
  },
  glyphSaved: {
    // Read by the `Ionicons` `color` prop. The tab bar's selected blue, so a
    // saved card and the Saved tab agree. Not the error red.
    color: "#023b8b",
  },
});
