/*
 * Date: 2026-12-05
 * MessageActionSheet: the bottom sheet a long-press on your own message opens -- edit, remove, cancel.
 * Used by src/app/conversation/[id].tsx.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Primary text. Row labels and their glyphs. */
const TEXT_PRIMARY = "#12161D";
/** Error. Remove, and its glyph -- paired with the trash icon so the meaning
 *  isn't colour alone. */
const ERROR = "#DC2626";
/** Hairline. Row separators. */
const HAIRLINE = "#E2E6ED";

/** What {@link MessageActionSheet} takes. */
export interface MessageActionSheetProps {
  visible: boolean;
  /** A text message inside the window. Photos only get Remove. */
  canEdit: boolean;
  /** Past the 15-minute window: the sheet explains and offers only Cancel. */
  isExpired: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onDismiss: () => void;
  isRemoving: boolean;
}

/*
* Def: MessageActionSheet
* Desc: Slides up from the bottom over a dimmed backdrop, which also dismisses
* it -- FilterSheet's pattern. Edit shows only for text; Remove for any of the
* viewer's messages; Cancel always, set apart below a rule.
* Return: the sheet.
*/
export function MessageActionSheet({
  visible,
  canEdit,
  isExpired,
  onEdit,
  onRemove,
  onDismiss,
  isRemoving,
}: MessageActionSheetProps) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onDismiss}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close message options"
        onPress={onDismiss}
        style={styles.backdrop}
      />

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
        {isExpired ? (
          <Text style={styles.note}>
            You can only edit or remove a message within 15 minutes of sending it.
          </Text>
        ) : (
          <>
            {canEdit ? (
              <SheetRow icon="create-outline" label="Edit message" onPress={onEdit} />
            ) : null}
            <SheetRow
              icon="trash-outline"
              label="Remove message"
              onPress={onRemove}
              isDestructive
              isBusy={isRemoving}
            />
          </>
        )}

        <View style={styles.cancelRule} />
        <SheetRow label="Cancel" onPress={onDismiss} isCentered />
      </View>
    </Modal>
  );
}

/** What {@link SheetRow} takes. */
interface SheetRowProps {
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  isDestructive?: boolean;
  isBusy?: boolean;
  isCentered?: boolean;
}

/*
* Def: SheetRow
* Desc: One 56pt option -- glyph and label, or a centred label for Cancel.
* Busy swaps the glyph for a spinner and holds further taps.
* Return: the row.
*/
function SheetRow({
  icon,
  label,
  onPress,
  isDestructive = false,
  isBusy = false,
  isCentered = false,
}: SheetRowProps) {
  const tone = isDestructive ? styles.destructive : styles.normal;

  return (
    <Pressable
      onPress={onPress}
      disabled={isBusy}
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      accessibilityState={{ busy: isBusy }}
      style={({ pressed }) => [
        styles.row,
        isCentered ? styles.rowCentered : null,
        pressed ? styles.rowPressed : null,
      ]}
    >
      {isBusy ? (
        <ActivityIndicator size="small" color={tone.color} />
      ) : icon !== undefined ? (
        <Ionicons name={icon} size={22} color={tone.color} />
      ) : null}
      <Text style={[styles.label, tone]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    // Black at 40%, as FilterSheet: the thread stays visible behind.
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  sheet: {
    paddingTop: 8,
    paddingHorizontal: 8,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    // Card white.
    backgroundColor: "#FFFFFF",
  },
  note: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    textAlign: "center",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    // Secondary text.
    color: "#4C5566",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: 14,
  },
  rowCentered: {
    justifyContent: "center",
  },
  rowPressed: {
    // Input fill -- the press feedback, as ConversationMenu's rows.
    backgroundColor: "#EFF1F5",
  },
  label: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_500Medium",
  },
  normal: {
    color: TEXT_PRIMARY,
  },
  destructive: {
    color: ERROR,
  },
  cancelRule: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
    marginHorizontal: 8,
    backgroundColor: HAIRLINE,
  },
});
