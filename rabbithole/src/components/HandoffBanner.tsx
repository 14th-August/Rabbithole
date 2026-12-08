/*
 * Date: 2026-12-05
 * HandoffBanner (the Received/Sold and Still waiting pills) and HandoffStatus (the top-of-chat notice).
 * Used by src/app/conversation/[id].tsx, which decides the stage via handoffStage.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import type { HandoffStage } from "@/lib/utils";

/** Brand, selected -- the back chevron's blue. The pills' outline, labels
 *  and spinner. */
const BRAND_SELECTED = "#023b8b";
/** Secondary text. The status sentence and its glyph. */
const TEXT_SECONDARY = "#4C5566";

/** Grows each 28pt pill's tap area to the 44pt floor without changing its look. */
const PILL_HIT_SLOP = { top: 8, bottom: 8, left: 0, right: 0 };

/** What {@link HandoffBanner} takes. */
export interface HandoffBannerProps {
  isSeller: boolean;
  onConfirm: () => void;
  /** "Still waiting" -- hides the pills until the thread is reopened. */
  onDismiss: () => void;
  isConfirming: boolean;
}

/*
* Def: HandoffBanner
* Desc: Two equal outlined pills above the composer -- Received (Sold for the
* seller) and Still waiting -- sized from the design reference. The 28pt pills
* reach the 44pt tap floor through hitSlop, not by growing.
* Return: the pill row.
*/
export function HandoffBanner({ isSeller, onConfirm, onDismiss, isConfirming }: HandoffBannerProps) {
  return (
    <View style={styles.row}>
      <Pressable
        onPress={onConfirm}
        disabled={isConfirming}
        hitSlop={PILL_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel={isSeller ? "I sold this item" : "I received this item"}
        accessibilityState={{ busy: isConfirming }}
        style={styles.pill}
      >
        {isConfirming ? (
          <ActivityIndicator size="small" color={styles.pillLabel.color} />
        ) : (
          <Text style={styles.pillLabel}>{isSeller ? "Sold" : "Received"}</Text>
        )}
      </Pressable>

      <Pressable
        onPress={onDismiss}
        disabled={isConfirming}
        hitSlop={PILL_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel="Still waiting, hide this for now"
        style={styles.pill}
      >
        <Text style={styles.pillLabel}>Still waiting</Text>
      </Pressable>
    </View>
  );
}

/** What {@link HandoffStatus} takes. */
export interface HandoffStatusProps {
  stage: HandoffStage;
  isSeller: boolean;
  otherUsername: string;
}

/*
* Def: HandoffStatus
* Desc: The notice at the top of the chat once anyone has confirmed, or the
* item sold elsewhere. Glyph and sentence together, so the state never rests
* on colour. Renders nothing for the stages with nothing to report.
* Return: the strip, or null.
*/
export function HandoffStatus({ stage, isSeller, otherUsername }: HandoffStatusProps) {
  const notice = noticeFor(stage, isSeller, otherUsername);
  if (notice === null) return null;

  return (
    <View style={styles.status} accessible accessibilityRole="text" accessibilityLabel={notice.text}>
      <Ionicons name={notice.icon} size={16} color={styles.statusText.color} />
      <Text style={styles.statusText}>{notice.text}</Text>
    </View>
  );
}

/*
* Def: noticeFor
* Desc: The top strip's glyph and sentence per stage, worded for the viewer's
* side -- the seller "sold", the buyer "received".
* Return: the notice, or null when there is nothing to say.
*/
function noticeFor(
  stage: HandoffStage,
  isSeller: boolean,
  otherUsername: string,
): { icon: keyof typeof Ionicons.glyphMap; text: string } | null {
  switch (stage) {
    case "none":
    case "ask":
      return null;
    case "theyConfirmed":
      return {
        icon: "information-circle-outline",
        text: isSeller
          ? `${otherUsername} marked this item received.`
          : `${otherUsername} marked this item sold.`,
      };
    case "waiting":
      return {
        icon: "time-outline",
        text: isSeller
          ? `You marked this item sold. Waiting for ${otherUsername} to confirm.`
          : `You marked this item received. Waiting for ${otherUsername} to confirm.`,
      };
    case "done":
      return { icon: "checkmark-circle", text: "Sold and received." };
    case "soldElsewhere":
      return { icon: "pricetag-outline", text: "This item has been sold." };
  }
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 20,
    // Centred in 16pt of space each side: 16 above keeps the pills off the
    // last message or photo; 8 below plus the composer's own 8pt top padding
    // makes the matching 16 to the input.
    paddingTop: 16,
    paddingBottom: 8,
  },
  pill: {
    flex: 1,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BRAND_SELECTED,
    // White, the same as the "Send a message" field below, so the pills read
    // as controls over the gradient rather than outlines on it.
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  pillLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_500Medium",
    color: BRAND_SELECTED,
  },
  status: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    // Input fill -- a quiet system band, not a message.
    backgroundColor: "#EFF1F5",
  },
  statusText: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
});
