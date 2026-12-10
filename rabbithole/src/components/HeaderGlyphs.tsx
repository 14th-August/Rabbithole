/*
 * Date: 2026-12-10
 * HeaderGlyphs: the bell and profile glyphs for root-level screens outside the tabs.
 * Used by src/app/edit/[id].tsx and src/app/user/[id].tsx.
*/

import { StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NotificationBell } from "@/components/NotificationBell";
import { ProfileGlyph } from "@/components/ProfileGlyph";

/*
* Def: HeaderGlyphs
* Desc: The same bell (badge and all) and avatar (tabs)/_layout.tsx floats
* over every tab, for screens pushed above the tabs. ScreenHeader reserves the
* 88pt these need when it has no `right` controls of its own.
* Return: the two floating glyphs.
*/
export function HeaderGlyphs() {
  const insets = useSafeAreaInsets();

  return (
    <>
      {/* Inline: a runtime inset. */}
      <NotificationBell style={[styles.bell, { top: insets.top + 8 }]} />
      <ProfileGlyph style={[styles.profile, { top: insets.top + 8 }]} />
    </>
  );
}

const styles = StyleSheet.create({
  profile: {
    position: "absolute",
    right: 16,
  },
  // Flush against the profile box, as in the tab layout.
  bell: {
    position: "absolute",
    right: 60,
  },
});
