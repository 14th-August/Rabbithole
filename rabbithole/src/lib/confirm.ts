/*
 * Date: 2026-12-10
 * confirmAction: a two-button "are you sure" that also works on web.
 * Used by src/app/conversation/[id].tsx for the handoff confirm and undo.
*/

import { Alert, Platform } from "react-native";

/*
* Def: confirmAction
* Desc: Alert.alert on native. React Native Web's Alert.alert does nothing at
* all, which left every button behind one dead on web, so there it is the
* browser's own confirm dialog -- title and message as one prompt.
* Return: nothing; runs onConfirm only on a yes.
*/
export function confirmAction(input: {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}): void {
  if (Platform.OS === "web") {
    if (window.confirm(`${input.title}\n\n${input.message}`)) input.onConfirm();
    return;
  }

  Alert.alert(input.title, input.message, [
    { text: "Cancel", style: "cancel" },
    {
      text: input.confirmLabel,
      style: input.destructive ? "destructive" : "default",
      onPress: input.onConfirm,
    },
  ]);
}
