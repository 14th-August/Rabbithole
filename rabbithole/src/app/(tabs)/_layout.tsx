/*
 * Date: 2026-12-10
 * The signed-in app's tab bar and backdrop, plus the bell and profile glyphs over it.
 * Arranges every screen in src/app/(tabs).
 */

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
// `expo-router` directly is the deprecated path since SDK 57.
import { Tabs } from "expo-router/js-tabs";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import background from "@/assets/images/tab-background.png";
import { NotificationBell } from "@/components/NotificationBell";
import { ProfileGlyph } from "@/components/ProfileGlyph";
import { useOverlay } from "@/lib/overlay";

/** The one brand blue, the back arrow's: every icon and label, the outline and the plus. */
const BRAND_SELECTED = "#023b8b";

/** The pill's own surface, and each tab scene's page white. */
const SURFACE = "#FFFFFF";

/** On brand: the plus glyph, against its blue fill. */
const ON_BRAND = "#FFFFFF";

/** Primary text. The pill's shadow. */
const TEXT_PRIMARY = "#12161D";

/** Under React Navigation's 28, which crowded the narrowed pill. */
const ICON_SIZE = 26;

/*
 * Def: iconColor
 * Desc: Narrows what React Navigation hands a tabBarIcon down to what Ionicons
 * takes. RN 0.88 widened ColorValue to admit null and number (a pre-processed
 * colour), neither of which the icon prop accepts. Both tints below are
 * stylesheet strings, so nothing is ever actually discarded here.
 * Return: the colour when it is a plain string, undefined otherwise.
 */
function iconColor(color: unknown): string | undefined {
  return typeof color === "string" ? color : undefined;
}

/*
 * Def: TabLayout
 * Desc: Arranges the five tabs and overlays the two header glyphs. Declaration
 * order IS left-to-right order: index first because it is the leftmost tab and
 * the screen the app opens on, create third because the raised circle has to be
 * the middle of five. JS tabs, not NativeTabs -- a native bar draws its own
 * shape and items, so the pill and the circle could only have been fakes
 * painted over it.
 * Return: the tab navigator, with the bell and profile control above it.
 */
export default function TabLayout() {
  // The pill switches off the bar's own safe-area padding, so it is paid here.
  const insets = useSafeAreaInsets();

  return (
    // SavesProvider and OverlayProvider are mounted in src/app/_layout.tsx.
    <>
      {/* The pill floats over the scenes, so cards scroll behind it rather
            than being cut off at a scene edge above it. */}
      <View style={styles.screen}>
        <Tabs
          // Per scene, not one backdrop behind the navigator: visited tabs stay
          // mounted, so a transparent scene would show the tab beneath it.
          screenLayout={({ children }) => (
            <View style={styles.screen}>
              <Image source={background} style={styles.backdrop} contentFit="cover" />
              {children}
            </View>
          )}
          screenOptions={{
            headerShown: false,
            // Opaque white under the backdrop, while its image decodes.
            sceneStyle: styles.scene,
            tabBarActiveTintColor: styles.tabIconSelected.color,
            tabBarInactiveTintColor: styles.tabIcon.color,
            // An explicit colour in here beats the active tint, so every label
            // wears the selected blue; the icon's fill carries selection.
            tabBarLabelStyle: styles.tabLabel,
            tabBarItemStyle: styles.tabBarItem,
            // Inline: a runtime inset, which a StyleSheet cannot hold.
            tabBarStyle: [styles.tabBar, { marginBottom: insets.bottom + 8 }],
          }}
        >
          {/* React Navigation calls tabBarIcon with { color, focused, size }.
                `color` is already resolved to the active or inactive tint set
                above, and `focused` is the boolean this swaps outline for filled
                on, so selection is never carried by colour alone. */}
          <Tabs.Screen
            name="index"
            options={{
              title: "Discover",
              // A storefront, not a grid: the shop, not the layout.
              tabBarIcon: ({ color, focused }) => (
                <Ionicons
                  name={focused ? "storefront" : "storefront-outline"}
                  size={ICON_SIZE}
                  color={iconColor(color)}
                />
              ),
            }}
          />

          <Tabs.Screen
            name="messages"
            options={{
              title: "Messages",
              tabBarIcon: ({ color, focused }) => (
                <Ionicons
                  name={focused ? "chatbubble-ellipses" : "chatbubble-ellipses-outline"}
                  size={ICON_SIZE}
                  color={iconColor(color)}
                />
              ),
            }}
          />

          <Tabs.Screen
            name="create"
            options={{
              // Empty, not absent — a caption would crowd the two labels beside it.
              title: "",
              // The only name a screen reader has for this tab.
              tabBarAccessibilityLabel: "Post a listing",
              // Skips the centring nudge; this one is meant to ride high.
              tabBarItemStyle: styles.tabBarItemRaised,
              // Takes `focused`, not `color`. The circle is its own fill rather
              // than a tinted glyph, so selection deepens the button's glow.
              tabBarIcon: ({ focused }) => (
                <View style={[styles.plus, focused ? styles.plusFocused : null]}>
                  <Ionicons name="add" size={24} color={styles.plusGlyph.color} />
                </View>
              ),
            }}
          />

          <Tabs.Screen
            name="saved"
            options={{
              title: "Saved",
              tabBarIcon: ({ color, focused }) => (
                <Ionicons
                  name={focused ? "heart" : "heart-outline"}
                  size={ICON_SIZE}
                  color={iconColor(color)}
                />
              ),
            }}
          />

          <Tabs.Screen
            name="uploads"
            options={{
              title: "Uploads",
              // A price tag, not an upload arrow: the listing, not the act.
              tabBarIcon: ({ color, focused }) => (
                <Ionicons
                  name={focused ? "pricetag" : "pricetag-outline"}
                  size={ICON_SIZE}
                  color={iconColor(color)}
                />
              ),
            }}
          />
        </Tabs>

        {/* Outside `Tabs`, which renders only its screens — a child here vanishes. */}
        <HeaderButtons />
      </View>
    </>
  );
}

/*
 * Def: HeaderButtons
 * Desc: The shared bell and avatar, floating over every tab at the top right.
 * They float outside every screen's own tree, so a screen's bottom sheet --
 * nested deep inside Tabs -- can never out-rank them in paint order; stepping
 * aside while one is open is the fix, since the sheet cannot step over them.
 * Return: the two absolutely-positioned glyphs, or nothing while a sheet is open.
 */
function HeaderButtons() {
  // Must match create.tsx and index.tsx: all put their top edge on
  // insets.top + 8, or the title stops sharing a centre line.
  const insets = useSafeAreaInsets();
  const { isOpen } = useOverlay();
  if (isOpen) return null;

  return (
    <>
      {/* Inline: a runtime inset, which a StyleSheet cannot hold. */}
      <NotificationBell style={[styles.bell, { top: insets.top + 8 }]} />
      <ProfileGlyph style={[styles.profile, { top: insets.top + 8 }]} />
    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  scene: {
    // Page background.
    backgroundColor: SURFACE,
  },
  tabBar: {
    // Floats: the scenes run the full height under it. Each list pads its own
    // end by useBottomTabBarHeight so the last row clears the pill.
    position: "absolute",
    // The pill the buttons and fields already wear.
    borderRadius: 999,
    // Not `left`/`right` — the base style sets `start`/`end`, which win.
    marginHorizontal: 24,
    // Sets the icon spacing. Items are `flex: 1` inside this, so widening it
    // narrows every slot AND leaves bare pill at the ends. Capping item width
    // instead packs all five to one side; that row has no `justifyContent`.
    paddingHorizontal: 14,
    height: 64,
    backgroundColor: SURFACE,
    // Both zeroed: a numeric height is taken verbatim, but the bar still adds
    // the safe-area inset as padding inside it and squashes the icons.
    paddingTop: 0,
    paddingBottom: 0,
    // A hairline all the way round, like the cards' outline. Not the default
    // top-only border, which on a pill draws a chord across the curve.
    borderWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: BRAND_SELECTED,
    // Grey and soft — a surface lifted off the page, not a light.
    shadowColor: TEXT_PRIMARY,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
  tabBarItem: {
    // Centres icon + label. React Navigation pins the column to the top and it
    // is 49pt tall (the UIKit bar height); half the 64pt pill's surplus evens it.
    paddingTop: 8,
  },
  tabBarItemRaised: {
    // The plus keeps the original top alignment.
    paddingTop: 0,
  },
  tabLabel: {
    // A point under React Navigation's default of 10.
    fontFamily: "Figtree_400Regular",
    fontSize: 9,
    // The selected blue, both states -- the same as the back arrow.
    color: BRAND_SELECTED,
  },
  tabIcon: {
    // Read by `tabBarInactiveTintColor`, not applied as a style. The same blue
    // as selected: the filled glyph alone carries selection.
    color: BRAND_SELECTED,
  },
  tabIconSelected: {
    // Read by `tabBarActiveTintColor`, not applied as a style.
    color: BRAND_SELECTED,
  },
  plus: {
    alignItems: "center",
    justifyContent: "center",
    width: 60,
    height: 60,
    borderRadius: 999,
    backgroundColor: BRAND_SELECTED,
    // Rides proud of the bar; the bar does not clip its items.
    marginTop: -6,
    // A glow in its own blue — the button lit, not held above a surface.
    shadowColor: BRAND_SELECTED,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    // Android has no shadowColor, so this is the whole effect there.
    elevation: 7,
  },
  plusFocused: {
    // The fill no longer changes with one blue, so selection brightens the
    // glow instead -- the other tabs swap to a filled glyph.
    shadowOpacity: 0.4,
    elevation: 10,
  },
  plusGlyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: ON_BRAND,
  },
  profile: {
    position: "absolute",
    // The same 16pt gutter the auth screens use.
    right: 16,
  },
  // Flush against the profile box, not gapped: a gutter between two touch
  // targets is a dead zone, and the 28pt glyphs already leave 16pt of air.
  bell: {
    position: "absolute",
    right: 60,
  },
});
