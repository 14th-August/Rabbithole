/*
 * Date: 2026-10-30
 * Turning database failures into sentences: toMessage, ok, fail, requireRows,
 * requireWrite.
 * Used by every file in src/lib/queries.
*/

import type { PostgrestError } from "@supabase/supabase-js";

import type { AsyncResult } from "@/lib/hooks";

/** Codes we can say something specific about. Unlisted ones fall through. */
const MESSAGES: Record<string, string> = {
  // insufficient_privilege. An RLS policy refused the write — INSERT, or UPDATE
  // failing a WITH CHECK. See requireRows for the case that does not error.
  "42501": "You don't have permission to do that.",

  // unique_violation. A duplicate save, a second review on one order, a username
  // someone just claimed, or a second request on a listing.
  "23505": "That's already there.",

  // foreign_key_violation. The row it pointed at is gone.
  "23503": "That item no longer exists.",

  // check_violation. A price below zero, a title over 200 chars, a rating
  // outside 1-5.
  "23514": "Some of those details aren't valid. Check the form and try again.",

  // PostgREST: .single() matched zero rows or more than one.
  PGRST116: "We couldn't find that.",

  // PostgREST: the JWT is expired or malformed.
  PGRST301: "Your session has expired. Please sign in again.",

  // private.hit_rate_limit(): a per-user rate limit refused the write.
  PT429: "You're doing that too quickly. Wait a moment, then try again.",
};

/*
* Def: toMessage
* Desc: Converts a PostgREST error into a sentence. Guessing at copy for an
* unmapped code is worse than admitting it is unhandled, so the original
* always reaches the console for debugging.
* Return: mapped copy, or a generic line.
*/
export function toMessage(error: PostgrestError): string {
  const known = MESSAGES[error.code];
  if (known !== undefined) return known;

  console.warn(`Unmapped database error ${error.code}: ${error.message}`);
  return "Something went wrong. Please try again.";
}

/** Wraps a failure. Returns `{ data: null, error: message }`. */
export function fail<T>(message: string): AsyncResult<T> {
  return { data: null, error: message };
}

/** Wraps a success. Returns `{ data, error: null }`. */
export function ok<T>(data: T): AsyncResult<T> {
  return { data, error: null };
}

/*
* Def: requireRows
* Desc: Guards a write that RLS can block silently -- the failure it catches
* produces no error at all. An UPDATE or DELETE filtered out by a USING clause
* matches zero rows and still succeeds, so every update and delete chains
* `.select()` and passes the rows here to find out.
* Return: the first row written, or a failure when nothing was.
*/
export function requireRows<T>(rows: T[] | null, message: string): AsyncResult<T> {
  if (rows === null || rows.length === 0) return fail(message);
  return ok(rows[0]!);
}

/*
* Def: requireWrite
* Desc: requireRows for a write whose row the caller does not want -- unsaving
* a listing, leaving a conversation. Exists because requireRows resolves to
* AsyncResult<T> and these call sites want AsyncResult<null>.
* Return: ok(null) on a real write, or a failure when nothing was written.
*/
export function requireWrite(rows: unknown[] | null, message: string): AsyncResult<null> {
  if (rows === null || rows.length === 0) return fail(message);
  return ok(null);
}
