/*
 * Date: 2026-12-10
 * usePresenceHeartbeat: keeps the signed-in user's last_active_at fresh.
 * Used by RootNavigator in src/app/_layout.tsx.
*/

import { useEffect } from "react";
import { AppState } from "react-native";

import { touchLastActive } from "@/lib/queries/profiles";
import type { Db } from "@/lib/supabase";

/** Under a third of presenceOf's 15-minute active window, so one dropped
 *  ping never turns a user amber while the app is open. */
const PING_EVERY_MS = 5 * 60 * 1000;

/*
* Def: usePresenceHeartbeat
* Desc: Pings once on sign-in, again each time the app comes back to the
* foreground, and every 5 minutes while it stays there. The interval only
* runs in the foreground -- a backgrounded app is not "active", and a timer
* there would burn battery to say otherwise. Failures are ignored, as
* touchLastActive's own contract allows.
* Return: nothing.
*/
export function usePresenceHeartbeat(db: Db, userId: string | null): void {
  useEffect(() => {
    if (userId === null) return;

    let timer: ReturnType<typeof setInterval> | null = null;

    const ping = () => {
      void touchLastActive(db, userId);
    };
    const start = () => {
      if (timer !== null) return;
      ping();
      timer = setInterval(ping, PING_EVERY_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };

    if (AppState.currentState === "active") start();

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") start();
      else stop();
    });

    return () => {
      subscription.remove();
      stop();
    };
  }, [db, userId]);
}
