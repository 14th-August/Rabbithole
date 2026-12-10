/*
 * Date: 2026-11-09
 * ScreenHeader: the pinned top header every tab screen wears.
 * Used by Discover, Saved, Create, Messages and Uploads.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Brand, selected -- the same blue as a selected tab. The back arrow and the title. */
const BRAND_SELECTED = "#023b8b";

/** Matches conversation/[id].tsx's own back-chevron tap area. */
const BACK_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/** What {@link ScreenHeader} takes. */
export interface ScreenHeaderProps {
  title: string;

  /** A chevron-back ahead of the title, wired to this. Omit on every tab
   *  root -- there is nothing under them to go back to. */
  onBack?: () => void;

  /** Rendered below the title row -- Discover's filter and search controls. */
  children?: ReactNode;
}

/*
* Def: ScreenHeader
* Desc: Pinned, not scrolled, at insets.top + 8 -- sits on the line
* (tabs)/_layout.tsx floats the bell and profile glyphs on, so the title and
* the two glyphs read as one header row. titleRow reserves paddingRight: 88,
* 44pt per flush control, so the title never sits under them.
* Return: the header, with optional controls beneath the title.
*/
export function ScreenHeader({ title, onBack, children }: ScreenHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <View style={styles.titleRow}>
        {onBack !== undefined ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={BACK_HIT_SLOP}
            style={styles.back}
          >
            <Ionicons name="chevron-back" size={24} color={styles.backIcon.color} />
          </Pressable>
        ) : null}

        <Text style={styles.title}>{title}</Text>
      </View>

      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 24,
    paddingBottom: 16,
    // Transparent: the header takes whatever page it sits on, so a white
    // screen (Messages) and a grey one show no seam.
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    height: 44,
    gap: 4,
    paddingRight: 88,
  },
  back: {
    width: 44,
    height: 44,
    // Flush with the page gutter -- the glyph, not this box, is the edge.
    marginLeft: -10,
    alignItems: "center",
    justifyContent: "center",
  },
  backIcon: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: BRAND_SELECTED,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_700Bold",
    letterSpacing: -0.3,
    // The back arrow's blue, so arrow and title read as one header.
    color: BRAND_SELECTED,
  },
});
