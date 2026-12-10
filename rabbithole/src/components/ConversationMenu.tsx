/*
 * Date: 2026-12-10
 * ConversationMenu: the thread's ⋮ options sheet, and the report-reason step behind it.
 * Used by src/app/conversation/[id].tsx.
*/

import { useState } from "react";

import { ActionSheet, type ActionSheetOption } from "@/components/ActionSheet";
import type { ReportReason } from "@/types";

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
* Desc: The thread's options as an ActionSheet. Report swaps the sheet's
* options for the reasons rather than opening a second sheet -- stacked
* Modals on iOS present one at a time -- and Cancel there steps back to the
* first set instead of closing.
* Return: the sheet.
*/
export function ConversationMenu({
  visible,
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
  * Desc: Closes the sheet and returns it to its first step, so the next open
  * never lands mid-report.
  * Return: nothing.
  */
  function handleDismiss() {
    setMode("menu");
    onDismiss();
  }

  const menuOptions: ActionSheetOption[] = [
    { key: "details", label: "See details", onPress: onSeeDetails },
    { key: "profile", label: "See profile", onPress: onSeeProfile },
    {
      key: "mute",
      label: isMuted ? "Unmute conversation" : "Mute conversation",
      onPress: onToggleMute,
    },
    ...(onMarkSold !== undefined
      ? [{ key: "mark", label: isSeller ? "Mark as sold" : "Mark as received", onPress: onMarkSold }]
      : []),
    ...(onUndoHandoff !== undefined
      ? [
          {
            key: "undo",
            label: isSeller ? "Undo mark as sold" : "Undo mark as received",
            onPress: onUndoHandoff,
          },
        ]
      : []),
    { key: "report", label: "Report user", destructive: true, onPress: () => setMode("report") },
  ];

  const reportOptions: ActionSheetOption[] = REPORT_REASONS.map(({ reason, label }) => ({
    key: reason,
    label,
    destructive: true,
    disabled: isReporting,
    onPress: () => onReport(reason),
  }));

  if (mode === "report") {
    return (
      <ActionSheet
        visible={visible}
        options={reportOptions}
        note={`Why are you reporting ${otherUsername}? They'll be blocked and this chat removed.`}
        error={reportError}
        cancelLabel="Back"
        onCancel={() => setMode("menu")}
        isLocked={isReporting}
      />
    );
  }

  return <ActionSheet visible={visible} options={menuOptions} onCancel={handleDismiss} />;
}
