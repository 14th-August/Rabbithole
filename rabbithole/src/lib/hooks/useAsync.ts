/*
 * Date: 2026-10-27
 * useAsync: runs one async action and tracks whether it is in flight.
 * Used by every screen with a submit button.
*/

import { useState } from "react";

/** Mirrors what `supabase-js` returns -- `{ data, error }`, never a thrown
 *  exception. Exactly one side is ever set; `error === null` means it worked. */
export interface AsyncResult<T> {
  data: T | null;
  error: string | null;
}

/** What {@link useAsync} hands back to a screen. */
export interface AsyncState<Args extends unknown[], T> {
  /**
   * Run the action. Resolves to the data on success, `null` on failure, so a
   * caller can branch on the return value without re-reading `error`:
   *
   * ```ts
   * const session = await submit.run({ email, password });
   * if (session) router.replace("/");
   * ```
   */
  run: (...args: Args) => Promise<T | null>;

  /** True while the action is running. Drives the button's spinner. */
  isPending: boolean;

  /** A sentence to show the user, or `null` when nothing has gone wrong. */
  error: string | null;

  /** Dismiss the current error — used when the user edits the form to retry. */
  clearError: () => void;
}

/*
* Def: useAsync
* Desc: Wraps an async action in loading and error state, so each screen does
* not retype the same bookkeeping and drift.
* Return: an AsyncState bound to `action`.
*/
export function useAsync<Args extends unknown[], T>(
  action: (...args: Args) => Promise<AsyncResult<T>>,
): AsyncState<Args, T> {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(...args: Args): Promise<T | null> {
    setIsPending(true);
    // Clear the old error up front, or a successful retry renders beneath a
    // stale message and looks like it failed too.
    setError(null);

    const result = await action(...args);

    setIsPending(false);

    if (result.error !== null) {
      setError(result.error);
      return null;
    }

    return result.data;
  }

  function clearError() {
    setError(null);
  }

  // No useCallback: `reactCompiler` is enabled and hand-memoising defeats it.
  return { run, isPending, error, clearError };
}
