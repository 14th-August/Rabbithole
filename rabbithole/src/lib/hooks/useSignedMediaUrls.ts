/*
 * Date: 2026-12-05
 * useSignedMediaUrls: signed URLs for a thread's attachments, in one batch.
 * Used by src/app/conversation/[id].tsx.
*/

import { useEffect, useState } from "react";

import { signMessageMedia } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";

/*
* Def: useSignedMediaUrls
* Desc: Signs every path not already signed, in one round trip per change --
* a 50-message thread costs one request, not one per bubble. The effect keys
* on the joined path list rather than the array, which is a new object every
* render and would re-run it each time. URLs are kept for the screen's
* lifetime; they last an hour, and a remount re-signs.
* Return: path -> signed URL, for the paths signed so far.
*/
export function useSignedMediaUrls(paths: string[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = paths.join("|");

  useEffect(() => {
    const missing = key === "" ? [] : key.split("|").filter((path) => urls[path] === undefined);
    if (missing.length === 0) return;

    let active = true;

    signMessageMedia(supabase, missing).then((result) => {
      if (active && result.data !== null) {
        const signed = result.data;
        setUrls((previous) => ({ ...previous, ...signed }));
      }
    });

    return () => {
      active = false;
    };
    // `urls` is read only to skip work already done; re-running when it
    // changes would sign nothing new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return urls;
}
