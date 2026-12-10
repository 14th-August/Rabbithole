/*
 * Date: 2026-12-07
 * useUnreadNotificationCount: the live unread count behind the bell's badge.
 * Used by NotificationBell, on the tabs and on screens pushed above them.
*/

import { useEffect, useId, useState } from "react";

import { getUnreadNotificationCount } from "@/lib/queries/notifications";
import type { Db } from "@/lib/supabase";

/** What {@link useUnreadNotificationCount} returns. */
export interface UnreadNotificationCount {
  count: number;
  /** Zeroes the badge at once -- for the tap that opens the list, which marks
   *  everything read a moment later. */
  clear: () => void;
}

/*
* Def: useUnreadNotificationCount
* Desc: Fetches the count, then keeps it live: a new notification bumps it, and
* any update (the list marking rows read) refetches it. `refreshKey` refetches
* too -- the caller passes the route, so returning from the list re-reads the
* truth. Signed out, the count is 0 and nothing subscribes.
* Return: the count and clear().
*/
export function useUnreadNotificationCount(
  db: Db,
  viewerId: string | null,
  refreshKey: string,
): UnreadNotificationCount {
  const [count, setCount] = useState(0);
  // More than one bell can be mounted at once (the tabs' under a pushed
  // profile's), and supabase-js hands a second channel of the same name back
  // already subscribed -- adding listeners to it throws. One name per bell.
  const instanceId = useId();

  useEffect(() => {
    if (viewerId === null) return;
    let active = true;

    getUnreadNotificationCount(db).then((result) => {
      if (active && result.data !== null) setCount(result.data);
    });

    return () => {
      active = false;
    };
  }, [db, viewerId, refreshKey]);

  useEffect(() => {
    if (viewerId === null) return;

    const channel = db
      .channel(`notifications:${viewerId}:${instanceId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${viewerId}` },
        () => setCount((previous) => previous + 1),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "notifications", filter: `user_id=eq.${viewerId}` },
        () => {
          getUnreadNotificationCount(db).then((result) => {
            if (result.data !== null) setCount(result.data);
          });
        },
      )
      .subscribe();

    return () => {
      db.removeChannel(channel);
    };
  }, [db, viewerId, instanceId]);

  return { count: viewerId === null ? 0 : count, clear: () => setCount(0) };
}
