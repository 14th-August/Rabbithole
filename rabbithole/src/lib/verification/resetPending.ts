/*
 * Date: 2026-12-10
 * The in-memory "a reset code is being redeemed" signal, and its subscription.
 * Set and cleared by auth.ts; read by AuthProvider.tsx to hold the reset gate.
*/

/** Why this exists: verifyOtp hands the app a session before
 *  begin_password_reset has set the server flag, and the profile read that
 *  session triggers can land first and say "no reset". This covers that gap;
 *  the server flag covers every later launch. */
let isPending = false;
const listeners = new Set<() => void>();

/*
* Def: setResetPending
* Desc: Flips the signal and tells subscribers. Only auth.ts calls it: before
* a code is redeemed, and again once the new password is set or the attempt
* has failed.
* Return: nothing.
*/
export function setResetPending(next: boolean): void {
  if (isPending === next) return;
  isPending = next;
  listeners.forEach((listener) => listener());
}

/*
* Def: subscribeResetPending
* Desc: The subscribe half of a useSyncExternalStore pair.
* Return: the unsubscribe function.
*/
export function subscribeResetPending(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The snapshot half of the pair. */
export function getResetPending(): boolean {
  return isPending;
}
