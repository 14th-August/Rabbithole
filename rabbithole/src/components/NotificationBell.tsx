/*
 * Date: 2026-12-10
 * NotificationBell: the bell with its live red unread count.
 * Used by src/app/(tabs)/_layout.tsx and HeaderGlyphs, so every screen's bell is the same one.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter, useSegments } from "expo-router";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { useUnreadNotificationCount } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";

/** Brand, selected -- the Discover title's blue. */
const BRAND_SELECTED = "#023b8b";

/** Neither glyph may slop inward: the bell sits flush against the profile box. */
const BELL_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 0 };

/*
* Def: NotificationBell
* Desc: A 44pt bell that opens /notifications, with a red count once anything
* is unread (9+ past nine), kept live by useUnreadNotificationCount. The route
* is its refresh key, so coming back from the list re-reads the true count;
* the tap clears it at once, since opening the list marks everything read.
* Return: the bell; the caller places it through `style`.
*/
export function NotificationBell({ style }: { style?: StyleProp<ViewStyle> }) {
  const router = useRouter();
  const { session } = useSession();
  const segments = useSegments();
  const unread = useUnreadNotificationCount(supabase, session?.user.id ?? null, segments.join("/"));

  return (
    <Pressable
      onPress={() => {
        unread.clear();
        router.push("/notifications");
      }}
      accessibilityRole="button"
      accessibilityLabel={unread.count > 0 ? `Notifications, ${unread.count} unread` : "Notifications"}
      hitSlop={BELL_HIT_SLOP}
      style={[styles.bell, style]}
    >
      <Ionicons name="notifications-outline" size={28} color={styles.glyph.color} />
      {unread.count > 0 ? (
        <View style={styles.badge} accessible={false}>
          <Text style={styles.badgeText}>{unread.count > 9 ? "9+" : String(unread.count)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bell: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  glyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: BRAND_SELECTED,
  },
  badge: {
    // Pinned to the bell's top-right, over the glyph's shoulder.
    position: "absolute",
    top: 2,
    right: 0,
    // Above the glyph on Android, where later siblings don't always win.
    zIndex: 1,
    elevation: 1,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    // Error red, paired with a number so it never rests on colour alone.
    backgroundColor: "#DC2626",
    // A white ring separates the badge from the glyph under it.
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  badgeText: {
    // The badge type: 12/16/600.
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Figtree_600SemiBold",
    // On brand.
    color: "#FFFFFF",
  },
});
