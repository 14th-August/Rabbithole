/*
 * Date: 2026-12-10
 * ActionSheet: options rising from the bottom -- one rounded group, Cancel apart below it.
 * Used by MessageActionSheet, ConversationMenu and the profile settings sheet.
 */

import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FieldError } from "@/components/FieldError";

/** Card white. The option group and the Cancel card. */
const SURFACE_CARD = "#FFFFFF";
/** Primary text. An ordinary option. */
const TEXT_PRIMARY = "#12161D";
/** Error. Destructive options, and Cancel, per the wireframe. */
const ERROR = "#DC2626";
/** Hairline. The rules between options. */
const HAIRLINE = "#E2E6ED";
/** Input fill. A pressed row sinks to it. */
const PRESSED = "#EFF1F5";

/** One row in the group. */
export interface ActionSheetOption {
  /** Stable React key; the label can change (Mute / Unmute). */
  key: string;
  label: string;
  onPress: () => void;
  /** Red. The label itself must still say what happens -- never colour alone. */
  destructive?: boolean;
  /** In flight: a spinner replaces the label and the row holds taps. */
  isBusy?: boolean;
  disabled?: boolean;
}

/** What {@link ActionSheet} takes. */
export interface ActionSheetProps {
  visible: boolean;
  options: readonly ActionSheetOption[];
  /** A grey line above the options -- a question, or why there are none. */
  note?: string;
  /** A failure from the last option tapped, shown above the options. */
  error?: string | null;
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  onCancel: () => void;
  /** Holds Cancel and the backdrop while something is in flight. */
  isLocked?: boolean;
}

/*
 * Def: ActionSheet
 * Desc: The wireframe's options sheet: a slide-up Modal over a dimmed
 * backdrop (a tap on it cancels), the options in one inset rounded card and
 * Cancel in its own card 8pt beneath, clear of the home indicator. A plain
 * Modal, like every other sheet here -- stacked Modals present one at a time
 * on iOS, so a second step swaps `options` rather than opening another.
 * Return: the sheet.
 */
export function ActionSheet({
  visible,
  options,
  note,
  error = null,
  cancelLabel = "Cancel",
  onCancel,
  isLocked = false,
}: ActionSheetProps) {
  const insets = useSafeAreaInsets();

  function handleCancel() {
    if (!isLocked) onCancel();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleCancel}>
      {/* The dim covers the whole screen, the sheet included: the gap between
          the two cards and their rounded corners show the dimmed page, not
          the white one. */}
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close options"
          onPress={handleCancel}
          style={styles.backdrop}
        />

        {/* Inline: the runtime safe-area inset. */}
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
          <View style={styles.group} accessibilityRole="menu">
            {note !== undefined ? <Text style={styles.note}>{note}</Text> : null}

            {error !== null ? (
              <View style={styles.error}>
                <FieldError message={error} />
              </View>
            ) : null}

            {options.map((option, index) => (
              <OptionRow
                key={option.key}
                option={option}
                hasRuleAbove={index > 0 || note !== undefined || error !== null}
              />
            ))}
          </View>

          <Pressable
            onPress={handleCancel}
            disabled={isLocked}
            accessibilityRole="button"
            accessibilityLabel={cancelLabel}
            accessibilityState={{ disabled: isLocked }}
            style={({ pressed }) => [
              styles.cancel,
              pressed ? styles.pressed : null,
              isLocked ? styles.dimmed : null,
            ]}
          >
            <Text style={[styles.label, styles.cancelLabel]}>{cancelLabel}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/*
 * Def: OptionRow
 * Desc: One 56pt centred option. Busy swaps the label for a spinner in the
 * label's own colour and holds further taps, keeping `busy` announced rather
 * than "unavailable".
 * Return: the row.
 */
function OptionRow({ option, hasRuleAbove }: { option: ActionSheetOption; hasRuleAbove: boolean }) {
  const isBusy = option.isBusy ?? false;
  const isDisabled = option.disabled ?? false;
  const tone = option.destructive ? styles.destructive : styles.normal;

  return (
    <Pressable
      onPress={option.onPress}
      disabled={isBusy || isDisabled}
      accessibilityRole="menuitem"
      accessibilityLabel={option.label}
      accessibilityState={{ busy: isBusy, disabled: isDisabled }}
      style={({ pressed }) => [
        styles.row,
        hasRuleAbove ? styles.ruleAbove : null,
        pressed ? styles.pressed : null,
        isDisabled ? styles.dimmed : null,
      ]}
    >
      {isBusy ? (
        <ActivityIndicator size="small" color={tone.color} />
      ) : (
        <Text style={[styles.label, tone]}>{option.label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    // Black at 40%, as FilterSheet: what is behind stays visible.
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  sheet: {
    paddingHorizontal: 8,
    gap: 8,
  },
  group: {
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: SURFACE_CARD,
  },
  note: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    textAlign: "center",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    // Tertiary text.
    color: "#6B7688",
  },
  error: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  row: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  ruleAbove: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  pressed: {
    backgroundColor: PRESSED,
  },
  dimmed: {
    opacity: 0.5,
  },
  label: {
    textAlign: "center",
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Figtree_500Medium",
  },
  normal: {
    color: TEXT_PRIMARY,
  },
  destructive: {
    color: ERROR,
  },
  cancel: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: SURFACE_CARD,
  },
  cancelLabel: {
    fontFamily: "Figtree_600SemiBold",
    color: ERROR,
  },
});
