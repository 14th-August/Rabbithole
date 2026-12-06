/*
 * Date: 2026-12-05
 * useSignedMediaUrls: signed URLs for a thread's attachments, in one batch, with failures and retry.
 * Used by src/app/conversation/[id].tsx.
*/

import { useEffect, useRef, useState } from "react";

import { signMessageMedia } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";

/** What {@link useSignedMediaUrls} returns. */
export interface SignedMediaUrls {
  /** path -> signed URL, for the paths signed so far. */
  urls: Record<string, string>;
  /** Paths that failed to sign or to load. */
  failed: Record<string, true>;
  /** Marks a path failed after its URL wouldn't load -- most often an expired
   *  URL in a thread left open past the hour. */
  markFailed: (path: string) => void;
  /** Clears a failed path and signs it again. */
  retry: (path: string) => void;
}

/*
* Def: useSignedMediaUrls
* Desc: Signs every path not yet requested, in one round trip per change. The
* effect keys on the joined path list, not the array (a new object every
* render). Requested paths live in a ref so the effect needn't read state it
* also writes; a refused path, or one marked failed, waits for retry().
* Return: the URLs, the failed paths, and markFailed / retry.
*/
export function useSignedMediaUrls(paths: string[]): SignedMediaUrls {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, true>>({});
  // Bumped by retry() so the effect re-runs for a path it already saw.
  const [attempt, setAttempt] = useState(0);
  const requested = useRef(new Set<string>());
  const key = paths.join("|");

  useEffect(() => {
    const missing = key === "" ? [] : key.split("|").filter((path) => !requested.current.has(path));
    if (missing.length === 0) return;

    const seen = requested.current;
    for (const path of missing) seen.add(path);
    let active = true;
    let settled = false;

    signMessageMedia(supabase, missing).then((result) => {
      settled = true;
      if (!active) return;

      const signed = result.data ?? {};
      setUrls((previous) => ({ ...previous, ...signed }));

      const refused = missing.filter((path) => signed[path] === undefined);
      if (refused.length > 0) {
        setFailed((previous) => {
          const next = { ...previous };
          for (const path of refused) next[path] = true;
          return next;
        });
      }
    });

    return () => {
      active = false;
      // An interrupted request never landed; let the next run ask again.
      if (!settled) for (const path of missing) seen.delete(path);
    };
  }, [key, attempt]);

  function markFailed(path: string) {
    setFailed((previous) => (previous[path] ? previous : { ...previous, [path]: true }));
  }

  function retry(path: string) {
    requested.current.delete(path);
    setFailed((previous) => {
      const { [path]: _cleared, ...rest } = previous;
      return rest;
    });
    setUrls((previous) => {
      const { [path]: _stale, ...rest } = previous;
      return rest;
    });
    setAttempt((count) => count + 1);
  }

  return { urls, failed, markFailed, retry };
}
