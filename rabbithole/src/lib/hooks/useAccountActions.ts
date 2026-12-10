/*
 * Date: 2026-12-10
 * useAccountActions: sign out and delete account, for the profile settings sheet.
 * Used by src/components/ProfileSettingsSheet.tsx.
*/

import { removeAvatar } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { deleteAccount, signOut, useSession } from "@/lib/verification";

import { useAsync } from "./useAsync";

/** What {@link useAccountActions} returns. */
export interface AccountActions {
  signOut: () => void;
  deleteAccount: () => void;
  isPending: boolean;
  error: string | null;
}

/*
* Def: useAccountActions
* Desc: The two account actions behind one pending flag. Neither navigates:
* the session ending flips the root layout's guard, and the router swaps to
* the sign-in screen itself. Deleting removes the avatar file first, while
* the account can still use Storage -- the RPC can't reach the file.
* Return: the actions and their shared state.
*/
export function useAccountActions(): AccountActions {
  const { session, profile } = useSession();
  const signOutTask = useAsync(() => signOut(supabase));
  const deleteTask = useAsync(async () => {
    const userId = session?.user.id ?? null;
    if (userId !== null) await removeAvatar(supabase, userId, profile?.avatar_path ?? null);
    return deleteAccount(supabase);
  });

  return {
    signOut: () => void signOutTask.run(),
    deleteAccount: () => void deleteTask.run(),
    isPending: signOutTask.isPending || deleteTask.isPending,
    error: signOutTask.error ?? deleteTask.error,
  };
}
