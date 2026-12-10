/*
 * Date: 2026-10-27
 * Button: the pill button, filled for `primary` and text-only for `ghost`.
 * Used by every screen with a submit or a secondary action.
*/

import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";

const BRAND = "#023b8b";
const ON_BRAND = "#FFFFFF";
const TEXT_TERTIARY = "#6B7688";

/** Default hitSlop for the text-only variant, which has no fill to aim at. */
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/**
 * Which of the two shapes to wear.
 * `primary` is the filled brand pill — one per screen, the thing the screen is
 * for. `ghost` is text-only, for the secondary action sitting under it.
 */
export type ButtonVariant = "primary" | "ghost";

/** Everything a {@link Button} takes. */
export interface ButtonProps {
  /** The visible text. Also the accessibility label unless one is given. */
  label: string;
  onPress: () => void;
  /** Defaults to `primary`. */
  variant?: ButtonVariant;
  isPending?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** Primary only. Replaces the fill while held -- opt-in, so every other
   *  primary button keeps its current press-has-no-fill-change behaviour
   *  unless it asks for this too. */
  pressedColor?: string;
}

/*
* Def: Button
* Desc: The pill, filled for `primary` and text-only for `ghost`. Dims or
* recolours while pending, and refuses a second press mid-flight.
* Return: the pressable pill.
*/
export function Button({
  label,
  onPress,
  variant = "primary",
  isPending = false,
  disabled = false,
  accessibilityLabel,
  style,
  pressedColor,
}: ButtonProps) {
  // A press mid-flight would fire the same action twice.
  const isInert = disabled || isPending;
  const isPrimary = variant === "primary";

  return (
    <Pressable
      onPress={onPress}
      disabled={isInert}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      // `busy` makes the wait audible. `disabled` alone announces
      // "unavailable", which is misleading for a button that is working.
      accessibilityState={{ disabled: isInert, busy: isPending }}
      hitSlop={isPrimary ? undefined : HIT_SLOP}
      style={({ pressed }) => [
        styles.button,
        isPrimary ? styles.primary : styles.ghost,
        // The filled pill dims whole; a text-only button recolours instead,
        isPrimary && isInert ? styles.dimmed : null,
        isPrimary && pressed && !isInert && pressedColor
          ? { backgroundColor: pressedColor }
          : null,
        style,
      ]}
    >
      {isPending ? (
        <ActivityIndicator color={isPrimary ? ON_BRAND : BRAND} />
      ) : (
        <Text
          style={[
            isPrimary ? styles.primaryLabel : styles.ghostLabel,
            !isPrimary && disabled ? styles.ghostLabelDisabled : null,
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    borderRadius: 999,
  },
  primary: {
    width: "100%",
    backgroundColor: BRAND,
  },
  ghost: {
    backgroundColor: "transparent",
  },
  dimmed: {
    opacity: 0.5,
  },
  primaryLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_600SemiBold",
    color: ON_BRAND,
  },
  ghostLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: BRAND,
  },
  ghostLabelDisabled: {
    color: TEXT_TERTIARY,
  },
});
