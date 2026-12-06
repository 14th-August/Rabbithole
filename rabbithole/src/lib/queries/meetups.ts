/*
 * Date: 2026-10-30
 * getMeetupSpots: the administered, safe public meetup places for a campus.
 * Not yet used by a screen -- create.tsx takes a free-text pickup hint instead.
*/

import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";
import type { Campus, MeetupSpot } from "@/types";

import { fail, ok, toMessage } from "./errors";

/*
* Def: getMeetupSpots
* Desc: The active spots on one campus, by name. Campus is a parameter rather
* than a client-side filter, since a spot on the wrong campus fails
* validate_listing()'s foreign-key check at submit. `is_active` is filtered
* separately -- retired spots keep their rows because past orders still point
* at them.
* Return: the spots, or `[]` for a campus nobody has added one for yet.
*/
export async function getMeetupSpots(
  db: Db,
  campus: Campus,
): Promise<AsyncResult<MeetupSpot[]>> {
  const { data, error } = await db
    .from("meetup_spots")
    .select("*")
    .eq("campus", campus)
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (error) return fail(toMessage(error));
  return ok(data ?? []);
}
