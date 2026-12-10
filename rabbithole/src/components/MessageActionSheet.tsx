/*
 * Date: 2026-12-10
 * MessageActionSheet: the options a long-press on your own message opens -- edit, remove, cancel.
 * Used by src/app/conversation/[id].tsx.
*/

import { ActionSheet, type ActionSheetOption } from "@/components/ActionSheet";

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
* Desc: The message rules on top of ActionSheet: Edit only for text, Remove
* for any of the viewer's messages, and past 15 minutes a note instead of
* either.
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
  const options: ActionSheetOption[] = isExpired
    ? []
    : [
        ...(canEdit ? [{ key: "edit", label: "Edit message", onPress: onEdit }] : []),
        {
          key: "remove",
          label: "Remove message",
          onPress: onRemove,
          destructive: true,
          isBusy: isRemoving,
        },
      ];

  return (
    <ActionSheet
      visible={visible}
      options={options}
      note={
        isExpired
          ? "You can only edit or remove a message within 15 minutes of sending it."
          : undefined
      }
      onCancel={onDismiss}
      isLocked={isRemoving}
    />
  );
}
