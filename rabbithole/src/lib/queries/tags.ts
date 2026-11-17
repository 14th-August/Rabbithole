/*
 * Date: 2026-10-30
 * attachTags: mints any tags that don't exist yet, and links them to a listing.
 * Used by createListing. Names arrive already normalised by normalizeTag.
*/

import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";

import { fail, ok, toMessage } from "./errors";

/*
* Def: attachTags
* Desc: Creates any tags that do not exist yet and links them all to a
* listing. Three statements: an `upsert` with `ignoreDuplicates` stays an
* INSERT rather than falling back to an UPDATE on conflict, since `tags` has
* no UPDATE policy -- a tag someone else minted would fail with 42501
* otherwise. Reading the ids back is a second query, since DO NOTHING returns
* only the rows it actually inserted.
* Return: ok(null) once the links are written; `[]` input costs no round trip.
*/
export async function attachTags(
  db: Db,
  listingId: string,
  names: readonly string[],
): Promise<AsyncResult<null>> {
  if (names.length === 0) return ok(null);

  const { error: mintError } = await db
    .from("tags")
    .upsert(
      names.map((name) => ({ name })),
      { onConflict: "name", ignoreDuplicates: true },
    );

  if (mintError) return fail(toMessage(mintError));

  // `citext`, so this matches regardless of case. The names are lowercased
  // before they get here anyway — the CHECK on the column demands it.
  const { data, error: readError } = await db.from("tags").select("id").in("name", names);

  if (readError) return fail(toMessage(readError));

  const rows = (data ?? []).map((tag) => ({ listing_id: listingId, tag_id: tag.id }));
  if (rows.length === 0) return ok(null);

  const { error: linkError } = await db.from("listing_tags").insert(rows);

  if (linkError) return fail(toMessage(linkError));
  return ok(null);
}
