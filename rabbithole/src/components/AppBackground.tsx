/*
 * Date: 2026-12-07
 * AppBackground: the app-wide gradient -- white, into a cool grey, into a soft dark blue.
 * Used once, by src/app/_layout.tsx, behind every screen; pages are transparent over it.
*/

import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet } from "react-native";

/** Top to bottom. A slow blend, like the reference: mostly white and grey
 *  where text sits, deepening to blue only near the bottom edge, where the
 *  floating tab bar covers most of it. Primary text stays above 7:1 and
 *  secondary text above 4.5:1 down to the 85% stop. */
const GRADIENT = ["#FFFFFF", "#EEF1F5", "#C3CEE0", "#8A9CC0"] as const;
const STOPS = [0, 0.5, 0.85, 1] as const;

/*
* Def: AppBackground
* Desc: A full-bleed vertical gradient pinned behind the navigator. One
* instance for the whole app, so moving between screens never re-draws or
* jumps the background.
* Return: the gradient layer.
*/
export function AppBackground() {
  return (
    <LinearGradient
      colors={GRADIENT}
      locations={STOPS}
      style={styles.fill}
      pointerEvents="none"
    />
  );
}

const styles = StyleSheet.create({
  fill: {
    // absoluteFillObject is gone in RN 0.88; spelled out instead.
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});
