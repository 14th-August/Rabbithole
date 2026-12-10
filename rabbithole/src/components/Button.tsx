/*
 * Date: 2026-10-27
 * Button: the pill button -- filled `primary`, outlined `outline`, text-only `ghost`.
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

/** Error red. An outline button that destroys something wears it, border and label. */
const DANGER = "#DC2626";

/** Default hitSlop for the text-only variant, which has no fill to aim at. */
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/**
 * Which of the three shapes to wear.
 * `primary` is the filled brand pill — one per screen, the thing the screen is
 * for. `outline` is the same pill unfilled, for actions beside or under it that
 * still need to look tappable. `ghost` is text-only, the lightest of the three.
 */
export type ButtonVariant = "primary" | "outline" | "ghost";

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
  /** Outline only. Red border and label, for an action that deletes or
   *  delists -- the label still has to say so; colour is the second cue. */
  destructive?: boolean;
}

/*
* Def: Button
* Desc: The pill, filled for `primary`, bordered for `outline`, text-only for
* `ghost`. The two pills dim while inert, ghost recolours; all three refuse a
* second press mid-flight.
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
  destructive = false,
}: ButtonProps) {
  // A press mid-flight would fire the same action twice.
  const isInert = disabled || isPending;
  const isPrimary = variant === "primary";
  const isOutline = variant === "outline";
  const isDanger = isOutline && destructive;

  return (
    <Pressable
      onPress={onPress}
      disabled={isInert}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      // `busy` makes the wait audible. `disabled` alone announces
      // "unavailable", which is misleading for a button that is working.
      accessibilityState={{ disabled: isInert, busy: isPending }}
      hitSlop={variant === "ghost" ? HIT_SLOP : undefined}
      style={({ pressed }) => [
        styles.button,
        isPrimary ? styles.primary : isOutline ? styles.outline : styles.ghost,
        isDanger ? styles.outlineDanger : null,
        // Either pill dims whole; a text-only button recolours instead.
        (isPrimary || isOutline) && isInert ? styles.dimmed : null,
        isPrimary && pressed && !isInert && pressedColor
          ? { backgroundColor: pressedColor }
          : null,
        style,
      ]}
    >
      {isPending ? (
        <ActivityIndicator
          color={isPrimary ? ON_BRAND : isDanger ? DANGER : BRAND}
        />
      ) : (
        <Text
          style={[
            isPrimary ? styles.primaryLabel : isOutline ? styles.outlineLabel : styles.ghostLabel,
            isDanger ? styles.outlineLabelDanger : null,
            variant === "ghost" && disabled ? styles.ghostLabelDisabled : null,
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
  outline: {
    // Width is the caller's: these usually share a row.
    borderWidth: 1.5,
    borderColor: BRAND,
    backgroundColor: "transparent",
  },
  outlineDanger: {
    borderColor: DANGER,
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
  outlineLabel: {
    // The primary label's type, so a filled and an outlined pill side by side
    // differ only in fill.
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_600SemiBold",
    color: BRAND,
  },
  outlineLabelDanger: {
    color: DANGER,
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
