/*
 * Date: 2026-10-28
 * The one-shot flag that decides whether to greet a brand-new account.
 * Used by auth.ts (sets it) and WelcomeOverlay.tsx (reads it).
*/

// Installs a `localStorage` global backed by on-device SQLite. Needed here
// because `auth.ts` imports the client as a type only, which TypeScript erases,
// so nothing else pulls the install in at runtime.
import "expo-sqlite/localStorage/install";

/** Namespaced so it cannot collide with the keys `supabase-js` writes. */
const PENDING_KEY = "rabbithole.pendingWelcome";

/*
* Def: markWelcomePending
* Desc: Flags an account as created but not yet greeted. Call after
* confirmation succeeds, never after an ordinary sign-in.
* Return: nothing. A failed write costs a welcome screen and nothing else.
*/
export function markWelcomePending(userId: string): void {
  try {
    localStorage.setItem(PENDING_KEY, userId);
  } catch (error) {
    console.warn("Could not flag the welcome screen:", error);
  }
}

/*
* Def: consumeWelcome
* Desc: Asks whether to greet this user and forgets the answer in the same
* breath, keyed by user id so a shared phone cannot greet the wrong person.
* Return: true only for the account just confirmed, and only the first time.
*/
export function consumeWelcome(userId: string): boolean {
  try {
    const pending = localStorage.getItem(PENDING_KEY);
    if (pending !== userId) return false;

    localStorage.removeItem(PENDING_KEY);
    return true;
  } catch (error) {
    console.warn("Could not read the welcome flag:", error);
    return false;
  }
}
