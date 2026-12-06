/*
 * Date: 2026-10-30
 * Reading and writing a person: my_profile and public_profiles, never
 * `profiles` itself.
 * Used by profile.tsx; updateMyProfile has no caller yet.
*/

import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";
import type { Campus, MyProfile, PublicProfile } from "@/types";

import { fail, ok, requireWrite, toMessage } from "./errors";
import { viewRow, viewRows } from "./rows";

/** The columns a user may change about themselves. Mirrors the UPDATE grant
 *  exactly -- hand-written rather than `Partial<MyProfile>`, which would
 *  offer `rating_avg` and fail only at runtime. */
export interface ProfileEdit {
  username: string;
  bio: string | null;
  campus: Campus | null;
  avatar_path: string | null;
  show_last_active: boolean;
  allow_follows: boolean;
  notify_messages: boolean;
  notify_orders: boolean;
  notify_new_listings: boolean;
  notify_listing_expiry: boolean;
}

/*
* Def: getMyProfile
* Desc: The signed-in user's own profile, preferences included. No
* `.eq("id", ...)` -- the view's WHERE on `auth.uid()` is the authorization.
* Return: `null` data with no error when the row does not exist yet -- a real
* window between auth.users being written and handle_new_user creating it.
*/
export async function getMyProfile(db: Db): Promise<AsyncResult<MyProfile | null>> {
  const { data, error } = await db.from("my_profile").select("*").maybeSingle();

  if (error) return fail(toMessage(error));
  return ok(viewRow<MyProfile>(data));
}

/*
* Def: getPublicProfile
* Desc: Someone else's profile, as the rest of campus sees it. `last_active_at`
* is null for two reasons -- never active, or active but hidden -- and the view
* does not say which, so callers must not try to tell them apart.
* Return: `null` data with no error for an id nobody holds.
*/
export async function getPublicProfile(
  db: Db,
  userId: string,
): Promise<AsyncResult<PublicProfile | null>> {
  const { data, error } = await db
    .from("public_profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();

  if (error) return fail(toMessage(error));
  return ok(viewRow<PublicProfile>(data));
}

/*
* Def: getProfileByUsername
* Desc: The same profile, found by the handle people actually see.
* Case-insensitive without asking, since `profiles.username` is `citext`.
* Return: `null` data with no error for an unknown username.
*/
export async function getProfileByUsername(
  db: Db,
  username: string,
): Promise<AsyncResult<PublicProfile | null>> {
  const { data, error } = await db
    .from("public_profiles")
    .select("*")
    .eq("username", username.trim())
    .maybeSingle();

  if (error) return fail(toMessage(error));
  return ok(viewRow<PublicProfile>(data));
}

/*
* Def: getPublicProfiles
* Desc: Several public profiles at once -- for a list of reviewers or followed
* sellers, where one fetch per row would be a request per row. Not used by the
* feed: `listing_summaries` already embeds its seller.
* Return: the matching profiles, or `[]` with no round trip for an empty input.
*/
export async function getPublicProfiles(
  db: Db,
  userIds: string[],
): Promise<AsyncResult<PublicProfile[]>> {
  if (userIds.length === 0) return ok([]);

  const { data, error } = await db
    .from("public_profiles")
    .select("*")
    .in("id", userIds);

  if (error) return fail(toMessage(error));
  return ok(viewRows<PublicProfile>(data));
}

/*
* Def: updateMyProfile
* Desc: Changes part of your own profile. `userId` narrows the statement,
* which is not security -- the policy already restricts it to the caller's
* row -- but an UPDATE with no WHERE is a thing nobody should write, even when
* a policy makes it safe.
* Return: the refreshed profile, read back from `my_profile` since `profiles`
* denies `select *` on the update itself.
*/
export async function updateMyProfile(
  db: Db,
  userId: string,
  patch: Partial<ProfileEdit>,
): Promise<AsyncResult<MyProfile | null>> {
  // `.select("id")`, not `.select()`. The grants permit reading `id`; a bare
  // `.select()` expands to every column and is refused outright.
  const { data, error } = await db
    .from("profiles")
    .update(patch)
    .eq("id", userId)
    .select("id");

  if (error) {
    // 23505 on this table means one thing, and the generic "That's already
    // there." does not tell the user which field to fix.
    if (error.code === "23505" && patch.username !== undefined) {
      return fail(`${patch.username} is already taken. Try another username.`);
    }
    return fail(toMessage(error));
  }

  // An UPDATE filtered out by a USING clause matches zero rows and reports no
  // error, so the row count is the only evidence the write landed.
  const wrote = requireWrite(data, "That profile is no longer yours to change.");
  if (wrote.error !== null) return fail(wrote.error);

  return getMyProfile(db);
}

/*
* Def: touchLastActive
* Desc: Records that the user is around. Called on app foreground, not per
* screen. `last_active_at` is write-only to a client -- it only leaves through
* `public_profiles`, and only when `show_last_active` is true. No requireWrite:
* a zero-row update means the session outlived the account, which the next
* real request surfaces properly.
* Return: AsyncResult<null>, safe to ignore -- a failed presence ping is not
* worth a message or a retry.
*/
export async function touchLastActive(
  db: Db,
  userId: string,
): Promise<AsyncResult<null>> {
  const { error } = await db
    .from("profiles")
    .update({ last_active_at: new Date().toISOString() })
    .eq("id", userId);

  if (error) return fail(toMessage(error));
  return ok(null);
}
