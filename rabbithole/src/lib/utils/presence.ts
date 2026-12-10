/*
 * Date: 2026-12-10
 * presenceOf: a profile's presence dot from its last_active_at.
 * Used by src/components/ProfileView.tsx.
*/

/** The dot's state. `null` draws no dot. */
export type Presence = "active" | "away" | "offline";

/** Active means seen this recently. The heartbeat pings every 5 minutes, so
 *  15 is three missed pings, not one. */
const ACTIVE_WINDOW_MS = 15 * 60 * 1000;

/*
* Def: presenceOf
* Desc: Green within 15 minutes, amber earlier the same local day, red before
* that. `null` in, `null` out: public_profiles hides last_active_at when the
* user turned it off, and "hidden" must not render as "offline".
* Return: the presence, or null for no dot.
*/
export function presenceOf(lastActiveAt: string | null, now: Date): Presence | null {
  if (lastActiveAt === null) return null;

  const seen = new Date(lastActiveAt);
  if (Number.isNaN(seen.getTime())) return null;

  if (now.getTime() - seen.getTime() <= ACTIVE_WINDOW_MS) return "active";

  const sameDay =
    seen.getFullYear() === now.getFullYear() &&
    seen.getMonth() === now.getMonth() &&
    seen.getDate() === now.getDate();

  return sameDay ? "away" : "offline";
}
