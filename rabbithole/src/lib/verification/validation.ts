/*
 * Date: 2026-10-28
 * Client-side mirrors of the email and username rules the database enforces.
 * Used by the sign-in and sign-up screens, before a round trip is spent.
*/

/*
* Def: isValidEmail
* Desc: Shape only -- one @ and a dot after it. Not RFC-strict on purpose; the
* real check is whether GoTrue accepts it.
* Return: true for a plausible address.
*/
export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/** The campus domain. Only worth calling once isValidEmail has passed, since
 *  it accepts `@my.viu.ca` with nothing in front of it. */
const CAMPUS_EMAIL = /@my\.viu\.ca$/i;

/*
* Def: isCampusEmail
* Desc: Whether an address belongs to a VIU student. A keyboard convenience,
* not the gate -- the server-side auth hook enforces this regardless.
* Return: true for a student address.
*/
export function isCampusEmail(value: string): boolean {
  return CAMPUS_EMAIL.test(value.trim());
}

/** Mirrors `minimum_password_length` in supabase/config.toml and on the
 *  hosted project. Raise all three together. */
export const PASSWORD_MIN = 6;

/** Mirrors the CHECK on `profiles.username` and `is_username_available()`,
 *  so a malformed name costs a keystroke instead of a round trip. */
const USERNAME = /^[A-Za-z0-9_]{3,30}$/;

/*
* Def: validateUsername
* Desc: Checks length and character set against the same limits the database
* enforces.
* Return: a sentence naming what's wrong, or null when the name is well formed.
*/
export function validateUsername(value: string): string | null {
  const username = value.trim();

  if (username === "") return "Pick a username.";
  if (username.length < 3) return "Usernames are at least 3 characters.";
  if (username.length > 30) return "Usernames are at most 30 characters.";
  if (!USERNAME.test(username)) return "Letters, numbers and underscores only.";

  return null;
}
