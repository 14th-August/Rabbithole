/*
 * Date: 2026-12-07
 * searchTokens: splits a typed search into the words the listing search matches.
 * Used by getListingFeed in src/lib/queries/listings.ts.
*/

/** Words beyond this are ignored -- each adds a filter group to the query. */
export const MAX_SEARCH_TOKENS = 6;

/*
* Def: searchTokens
* Desc: Lower-cases the query and keeps only runs of letters and digits, so a
* token can never carry a character PostgREST's filter syntax treats as
* special (`,` `.` `:` `(` `)` `*` `"`) or an ILIKE wildcard (`%` `_`).
* Duplicates are dropped. A one-character word matches inside nearly every
* listing, so it is dropped whenever a longer word is present ("a calc" is
* "calc"); the cap is applied after that, so real words aren't the ones lost.
* Return: the tokens, in typed order; [] for a query with no letters or digits.
*/
export function searchTokens(query: string): string[] {
  const words = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];
  const meaningful = words.some((word) => word.length > 1)
    ? words.filter((word) => word.length > 1)
    : words;
  return meaningful.slice(0, MAX_SEARCH_TOKENS);
}
