/*
 * Date: 2026-12-05
 * ConversationMenu: the thread's ⋮ dropdown, and the report-reason step behind it.
 * Used by src/app/conversation/[id].tsx.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { FieldError } from "@/components/FieldError";
import type { ReportReason } from "@/types";

/** Primary text. Item labels and their glyphs. */
const TEXT_PRIMARY = "#12161D";
/** Tertiary text. The report step's prompt. */
const TEXT_TERTIARY = "#6B7688";
/** Error. Report user, the one destructive item, and its glyph. */
const ERROR = "#DC2626";
/** Hairline. The card's border and the rule between items. */
const HAIRLINE = "#E2E6ED";

/** The reasons a person reports a person. `prohibited_item`, `counterfeit`
 *  and `academic_dishonesty` describe a listing, not a user. */
const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
  { reason: "harassment", label: "Harassment" },
  { reason: "scam_or_fraud", label: "Scam or fraud" },
  { reason: "spam", label: "Spam" },
  { reason: "other", label: "Something else" },
];

/** What {@link ConversationMenu} needs from the thread screen. */
export interface ConversationMenuProps {
  visible: boolean;
  /** The card sits this far from the top -- the header's own bottom edge. */
  top: number;
  otherUsername: string;
  isMuted: boolean;
  /** Picks "Mark as sold" over "Mark as received". */
  isSeller: boolean;

  onSeeDetails: () => void;
  onSeeProfile: () => void;
  onToggleMute: () => void;
  /** Omitted once the viewer has confirmed (or there's nothing to confirm) --
   *  the row is hidden then. */
  onMarkSold?: () => void;
  /** Only while the viewer confirmed and the other side hasn't -- the row is
   *  hidden otherwise. */
  onUndoHandoff?: () => void;
  onReport: (reason: ReportReason) => void;
  isReporting: boolean;
  reportError: string | null;

  onDismiss: () => void;
}

/*
* Def: ConversationMenu
* Desc: A plain transparent Modal with a full-bleed dismiss backdrop, the same
* shape ListingDetailSheet uses, and a small card pinned under the ⋮ button.
* Report swaps the card's contents for a reason list rather than opening a
* second modal: stacked Modals on iOS present one at a time.
* Return: the menu.
*/
export function ConversationMenu({
  visible,
  top,
  otherUsername,
  isMuted,
  isSeller,
  onSeeDetails,
  onSeeProfile,
  onToggleMute,
  onMarkSold,
  onUndoHandoff,
  onReport,
  isReporting,
  reportError,
  onDismiss,
}: ConversationMenuProps) {
  const [mode, setMode] = useState<"menu" | "report">("menu");

  /*
  * Def: handleDismiss
  * Desc: Closes the menu and returns it to its first step, so the next open
  * never lands mid-report. Ignored while a report is in flight.
  * Return: nothing.
  */
  function handleDismiss() {
    if (isReporting) return;
    setMode("menu");
    onDismiss();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleDismiss}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleDismiss}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
        />

        {/* Inline: `top` is the screen's runtime safe-area inset. */}
        <View style={[styles.card, { top }]} accessibilityRole="menu">
          {mode === "menu" ? (
            <>
              <MenuItem icon="pricetag-outline" label="See details" onPress={onSeeDetails} />
              <MenuItem icon="person-outline" label="See profile" onPress={onSeeProfile} />
              <MenuItem
                icon={isMuted ? "notifications-outline" : "notifications-off-outline"}
                label={isMuted ? "Unmute conversation" : "Mute conversation"}
                onPress={onToggleMute}
              />
              {onMarkSold !== undefined ? (
                <MenuItem
                  icon="checkmark-circle-outline"
                  label={isSeller ? "Mark as sold" : "Mark as received"}
                  onPress={onMarkSold}
                />
              ) : null}
              {onUndoHandoff !== undefined ? (
                <MenuItem
                  icon="arrow-undo-outline"
                  label={isSeller ? "Undo mark as sold" : "Undo mark as received"}
                  onPress={onUndoHandoff}
                />
              ) : null}
              <MenuItem
                icon="flag-outline"
                label="Report user"
                isDestructive
                isLast
                onPress={() => setMode("report")}
              />
            </>
          ) : (
            <>
              <Text style={styles.prompt}>
                {`Why are you reporting ${otherUsername}? They'll be blocked and this chat removed.`}
              </Text>

              {reportError !== null ? (
                <View style={styles.error}>
                  <FieldError message={reportError} />
                </View>
              ) : null}

              {REPORT_REASONS.map(({ reason, label }) => (
                <MenuItem
                  key={reason}
                  icon="flag-outline"
                  label={label}
                  isDestructive
                  isDisabled={isReporting}
                  onPress={() => onReport(reason)}
                />
              ))}

              <MenuItem
                icon="close"
                label="Cancel"
                isLast
                isDisabled={isReporting}
                onPress={() => setMode("menu")}
              />

              {isReporting ? (
                <View style={styles.busy} accessibilityState={{ busy: true }}>
                  <ActivityIndicator color={styles.busySpinner.color} />
                </View>
              ) : null}
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

/** What {@link MenuItem} needs to render one row. */
interface MenuItemProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  isDestructive?: boolean;
  isDisabled?: boolean;
  /** Drops the bottom rule on the card's final row. */
  isLast?: boolean;
}

/*
* Def: MenuItem
* Desc: One tappable row: glyph then label. Destructive rows go red in both
* glyph and text, and keep a flag glyph so colour is never the only signal.
* Return: the row.
*/
function MenuItem({
  icon,
  label,
  onPress,
  isDestructive = false,
  isDisabled = false,
  isLast = false,
}: MenuItemProps) {
  const colorStyle = isDestructive ? styles.destructive : styles.normal;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled }}
      style={({ pressed }) => [
        styles.item,
        isLast ? null : styles.itemRule,
        pressed ? styles.itemPressed : null,
        isDisabled ? styles.itemDisabled : null,
      ]}
    >
      <Ionicons name={icon} size={20} color={colorStyle.color} />
      <Text style={[styles.itemLabel, colorStyle]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
  },
  card: {
    position: "absolute",
    right: 16,
    width: 248,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: HAIRLINE,
    overflow: "hidden",
    // Card white.
    backgroundColor: "#FFFFFF",
    // A dropdown floats over the thread; a soft shadow separates it from
    // the white header it overlaps.
    shadowColor: "#000000",
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  itemRule: {
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  itemPressed: {
    // Input fill -- the pressed row sinks, the same grey a field wears.
    backgroundColor: "#EFF1F5",
  },
  itemDisabled: {
    opacity: 0.5,
  },
  itemLabel: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
  },
  normal: {
    color: TEXT_PRIMARY,
  },
  destructive: {
    color: ERROR,
  },
  prompt: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  error: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  busy: {
    paddingVertical: 12,
    alignItems: "center",
  },
  busySpinner: {
    color: TEXT_PRIMARY,
  },
});
