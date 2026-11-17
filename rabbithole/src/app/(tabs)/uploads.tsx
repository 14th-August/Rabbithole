/*
 * Date: 2026-11-09
 * Uploads -- the /uploads tab. Placeholder, not built yet.
 * Shows what you have posted; create.tsx already writes the rows it will read.
*/

import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Page background. Also the pinned header, so content does not show through it. */
const SURFACE_PAGE = "#F7F8FA";

/** Primary text. The screen title. */
const TEXT_PRIMARY = "#12161D";

/** Secondary text. The placeholder sentence. */
const TEXT_SECONDARY = "#4C5566";

/*
* Def: Uploads
* Desc: Your own listings. The rows exist -- create.tsx writes them -- so this
* needs only a seller-scoped read, which listings_seller_idx is built for.
* Return: the placeholder, under the same pinned header Discover and Saved use.
*/
export default function Uploads() {
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>Uploads</Text>
        </View>
      </View>

      <View style={styles.placeholder}>
        <Text style={styles.body}>Listings you post will appear here.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: SURFACE_PAGE,
  },
  header: {
    paddingHorizontal: 24,
    paddingBottom: 16,
    backgroundColor: SURFACE_PAGE,
  },
  titleRow: {
    // The floating controls' height in (tabs)/_layout.tsx, so the title and the
    // glyphs share a centre line.
    height: 44,
    justifyContent: "center",
    // Clears the bell and the profile glyph: 44 per flush control. The
    // derivation is in create.tsx, which carries the same value.
    paddingRight: 88,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700",
    letterSpacing: -0.3,
    color: TEXT_PRIMARY,
  },
  placeholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  body: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
    color: TEXT_SECONDARY,
  },
});
