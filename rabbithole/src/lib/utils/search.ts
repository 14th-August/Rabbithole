/*
 * Date: 2026-12-10
 * searchTokens and priceRangeForToken: what a typed search matches, as words and as a price.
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

/** The listings price cap in whole dollars; a longer number cannot be a price. */
const MAX_SEARCH_DOLLARS = 100_000;

/*
* Def: priceRangeForToken
* Desc: Reads a token of plain ASCII digits as a dollar amount: "80" is every
* price from $80.00 to $80.99, so a listing at $80.50 still answers to "80".
* `\p{N}` in searchTokens also admits other scripts' digits, which Number()
* would not read, hence the narrower test here.
* Return: the inclusive range in cents, or null when the token is not a price.
*/
export function priceRangeForToken(token: string): { min: number; max: number } | null {
  if (!/^[0-9]{1,6}$/.test(token)) return null;

  const dollars = Number(token);
  if (dollars > MAX_SEARCH_DOLLARS) return null;

  return { min: dollars * 100, max: dollars * 100 + 99 };
}
