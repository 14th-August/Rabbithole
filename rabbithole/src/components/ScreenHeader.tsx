/*
 * Date: 2026-11-09
 * ScreenHeader: the pinned top header every tab screen wears.
 * Used by Discover, Saved, Create, Messages and Uploads.
*/

import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** What {@link ScreenHeader} takes. */
export interface ScreenHeaderProps {
  title: string;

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
export function ScreenHeader({ title, children }: ScreenHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <View style={styles.titleRow}>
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
    backgroundColor: "#F7F8FA",
  },
  titleRow: {
    height: 44,
    justifyContent: "center",
    paddingRight: 88,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700",
    letterSpacing: -0.3,
    // Primary text.
    color: "#12161D",
  },
});
