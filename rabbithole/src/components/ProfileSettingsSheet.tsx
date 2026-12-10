/*
 * Date: 2026-12-10
 * ProfileSettingsSheet: the gear's options -- change password, sign out, delete account.
 * Used by src/app/profile.tsx and src/app/edit-profile.tsx.
*/

import { useState } from "react";

import { ActionSheet } from "@/components/ActionSheet";
import { useAccountActions } from "@/lib/hooks";

/** What {@link ProfileSettingsSheet} takes. */
export interface ProfileSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Takes the user to the password field -- the screen owns navigation. */
  onChangePassword: () => void;
}

/*
* Def: ProfileSettingsSheet
* Desc: An ActionSheet with a second, confirming step for Delete account --
* swapped in place, since stacked Modals present one at a time on iOS. The
* confirm step says what deleting does before anything happens.
* Return: the sheet.
*/
export function ProfileSettingsSheet({
  visible,
  onClose,
  onChangePassword,
}: ProfileSettingsSheetProps) {
  const actions = useAccountActions();
  const [step, setStep] = useState<"menu" | "confirmDelete">("menu");

  function close() {
    setStep("menu");
    onClose();
  }

  if (step === "confirmDelete") {
    return (
      <ActionSheet
        visible={visible}
        note="Deleting your account takes down your listings and signs you out for good. Your messages stay with the people you sent them to. This can't be undone."
        error={actions.error}
        options={[
          {
            key: "delete",
            label: "Delete my account",
            destructive: true,
            isBusy: actions.isPending,
            onPress: actions.deleteAccount,
          },
        ]}
        cancelLabel="Back"
        onCancel={() => setStep("menu")}
        isLocked={actions.isPending}
      />
    );
  }

  return (
    <ActionSheet
      visible={visible}
      error={actions.error}
      options={[
        {
          key: "password",
          label: "Change password",
          onPress: () => {
            close();
            onChangePassword();
          },
        },
        { key: "signout", label: "Sign out", isBusy: actions.isPending, onPress: actions.signOut },
        {
          key: "delete",
          label: "Delete account",
          destructive: true,
          onPress: () => setStep("confirmDelete"),
        },
      ]}
      onCancel={close}
      isLocked={actions.isPending}
    />
  );
}
