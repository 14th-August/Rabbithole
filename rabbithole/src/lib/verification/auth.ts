/*
 * Date: 2026-10-28
 * Creating, confirming, and ending a session: signUp, signIn, confirmSignUp,
 * resendSignUpCode, signOut, isUsernameAvailable, changePassword, deleteAccount,
 * and the reset trio requestPasswordReset, confirmPasswordReset, setNewPassword.
 * Used by the auth screens and the profile screens.
*/

import type { AuthError, Session } from "@supabase/supabase-js";
import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";
import { fail, ok, toMessage } from "../queries/errors";
import { setResetPending } from "./resetPending";
import { clearSignInStamp, markSignedIn } from "./sessionAge";
import { isCampusEmail, isValidEmail } from "./validation";
import { markWelcomePending } from "./welcome";

/** Mirrors the hosted project's `max_frequency` of one minute. Lives here, not
 *  on the verify screen, since it is a property of the auth server. */
export const RESEND_COOLDOWN_SECONDS = 60;

/** What a sign-in attempt concluded. An unconfirmed user is one step from
 *  done, not a failure, so it is a successful result with a different kind. */
export type SignInOutcome =
  | { kind: "signed-in"; session: Session }
  | { kind: "needs-verification"; email: string };

/** changePassword's refusal when the current password is wrong. Exported so
 *  the screen can put it under that field without copying the sentence. */
export const WRONG_CURRENT_PASSWORD = "Your current password isn't right.";

/** GoTrue codes we can say something specific about. Unlisted ones fall through. */
const MESSAGES: Record<string, string> = {
  invalid_credentials: "That email or password doesn't match.",
  email_not_confirmed: "Confirm your email address before signing in.",
  // GoTrue sends this for a mistyped code as well as an old one.
  otp_expired: "That code is wrong or has expired. Check it, or send a new one.",
  over_email_send_rate_limit: "Too many emails just went out. Wait a minute and try again.",
  over_request_rate_limit: "Too many attempts. Give it a moment and try again.",
  weak_password: "That password is too short. Pick a longer one.",
  same_password: "That's already your password. Pick a new one.",
  validation_failed: "Check those details and try again.",
  signup_disabled: "New accounts are closed right now.",
  user_banned: "This account has been suspended.",
};

/*
* Def: toAuthMessage
* Desc: Turns an AuthError into a sentence. The three checks run in this
* order on purpose, and each guards a real failure.
* Return: reviewed copy where there is some, a generic line otherwise.
*/
function toAuthMessage(error: AuthError): string {
  // Reviewed copy first: a wrong code is a 403 too (otp_expired), and its raw
  // "Token has expired or is invalid" is not a sentence for a student.
  const known = error.code ? MESSAGES[error.code] : undefined;
  if (known !== undefined) return known;

  // A 403 is the VIU gate, whose message was written and reviewed as user copy —
  // the only explanation a student gets for why their Gmail was refused.
  if (error.status === 403 && error.message) return error.message;

  // A request that never reached the server carries no code, so it would read as
  // "Something went wrong" and send people hunting for a password typo. This is
  // what a stopped local Supabase or a stale LAN address in .env looks like.
  // Matched on the class name because `isAuthRetryableFetchError` lives in
  // `@supabase/auth-js`, a transitive package we must not import.
  if (error.name === "AuthRetryableFetchError" || error.status === 0) {
    return "Can't reach the server. Check your connection, then try again.";
  }

  // An unmapped code means nobody has thought about this failure yet.
  console.warn(`Unmapped auth error ${error.code ?? error.status}: ${error.message}`);
  return "Something went wrong. Please try again.";
}

/*
* Def: isUsernameAvailable
* Desc: Whether a username is well formed and unclaimed. Calls
* `is_username_available`, granted to `anon` since signup has no session yet.
* Return: ok(false) for both a taken and a malformed name, which is why
* validateUsername runs first. A network failure returns the failure rather
* than guessing "available".
*/
export async function isUsernameAvailable(
  db: Db,
  username: string,
): Promise<AsyncResult<boolean>> {
  const { data, error } = await db.rpc("is_username_available", {
    p_username: username.trim(),
  });

  if (error) return fail(toMessage(error));
  return ok(data === true);
}

/*
* Def: signUp
* Desc: Creates an account and sends a 6-digit confirmation code. `username`
* rides in `options.data` to `raw_user_meta_data`, where handle_new_user()
* reads it. No real name is collected -- a VIU address is
* PreferredName.LastName@my.viu.ca and `profiles` is readable by every
* signed-in user, so a name would publish the campus directory.
* Return: only the email, never the user -- Supabase obfuscates an
* already-registered address, so signup cannot tell "sent" from "registered".
*/
export async function signUp(
  db: Db,
  input: { username: string; email: string; password: string },
): Promise<AsyncResult<{ email: string }>> {
  const email = input.email.trim().toLowerCase();
  const username = input.username.trim();

  const { error } = await db.auth.signUp({
    email,
    password: input.password,
    options: { data: { username } },
  });

  if (error === null) return ok({ email });

  // The trigger raises on a taken username and GoTrue flattens it to an opaque
  // 500. Ask again: if the name went in the half-second since the form checked,
  // say so, because "something went wrong" sends the user to retry the same form.
  const recheck = await isUsernameAvailable(db, username);
  if (recheck.data === false) {
    return fail(`${username} was just taken. Try another username.`);
  }

  return fail(toAuthMessage(error));
}

/*
* Def: signIn
* Desc: Signs in with a password. Does not resend a code on its own: a
* "Sign in" tap quietly sending mail is a surprise, and it would burn a
* rate-limit slot the caller may want for the user's own tap.
* Return: a SignInOutcome. An unconfirmed account comes back as
* needs-verification, not an error.
*/
export async function signIn(
  db: Db,
  input: { email: string; password: string },
): Promise<AsyncResult<SignInOutcome>> {
  const email = input.email.trim().toLowerCase();

  const { data, error } = await db.auth.signInWithPassword({
    email,
    password: input.password,
  });

  if (error) {
    if (error.code === "email_not_confirmed") {
      return ok({ kind: "needs-verification", email });
    }
    return fail(toAuthMessage(error));
  }

  // A null session here would mean the supabase-js contract changed under us.
  if (data.session === null) {
    return fail("Signed in, but no session came back. Please try again.");
  }

  // A password was just typed, so the five-day clock restarts.
  markSignedIn();

  return ok({ kind: "signed-in", session: data.session });
}

/*
* Def: confirmSignUp
* Desc: Exchanges a 6-digit code for a session. `type` is "email", not the
* deprecated "signup" -- the wrong one reports "Token has expired or is
* invalid" on a code that is neither. Note the asymmetry with
* resendSignUpCode, which does take "signup".
* Return: the new session.
*/
export async function confirmSignUp(
  db: Db,
  input: { email: string; token: string },
): Promise<AsyncResult<Session>> {
  const { data, error } = await db.auth.verifyOtp({
    email: input.email.trim().toLowerCase(),
    token: input.token,
    type: "email",
  });

  if (error) return fail(toAuthMessage(error));
  if (data.session === null) {
    return fail("That code was accepted but no session came back. Please try again.");
  }

  // A correct code proves ownership exactly as a password does.
  markSignedIn();

  // The only moment an account is provably new: confirmation happens once, and
  // this is the first session it ever holds. Flagging on sign-in would greet
  // returning users.
  markWelcomePending(data.session.user.id);

  return ok(data.session);
}

/*
* Def: resendSignUpCode
* Desc: Sends a fresh confirmation code to an unconfirmed account. `type` is
* "signup" here -- resend() takes a narrower union than verifyOtp() and has no
* "email" member. Distinct from signInWithOtp, which would start a new
* passwordless sign-in instead.
* Return: the address it sent to -- not null, which useAsync's run() also
* returns for a failure. Callers must respect RESEND_COOLDOWN_SECONDS.
*/
export async function resendSignUpCode(
  db: Db,
  input: { email: string },
): Promise<AsyncResult<{ email: string }>> {
  const email = input.email.trim().toLowerCase();
  const { error } = await db.auth.resend({ type: "signup", email });

  if (error) return fail(toAuthMessage(error));
  return ok({ email });
}

/*
* Def: signOut
* Desc: Ends the session. Do not navigate afterwards -- clearing the session
* fires onAuthStateChange, which flips the root-layout guard and swaps route
* groups, and navigating manually races that swap.
* Return: AsyncResult<null> rather than Promise<void>, so it can be handed to
* useAsync unchanged.
*/
export async function signOut(db: Db): Promise<AsyncResult<null>> {
  const { error } = await db.auth.signOut();

  if (error) return fail(toAuthMessage(error));

  // Drop the stamp with the session, so the next sign-in starts a fresh clock
  // rather than inheriting the previous user's.
  clearSignInStamp();
  setResetPending(false);

  return ok(null);
}

/*
* Def: changePassword
* Desc: Checks the current password by signing in with it (which only
* refreshes this session), then sets the new one. secure_password_change is
* off, so GoTrue itself wouldn't ask -- the check is what stops anyone holding
* an unlocked phone from locking the owner out.
* Return: ok(null), or a sentence naming which password was the problem.
*/
export async function changePassword(
  db: Db,
  input: { email: string; currentPassword: string; newPassword: string },
): Promise<AsyncResult<null>> {
  const check = await db.auth.signInWithPassword({
    email: input.email,
    password: input.currentPassword,
  });
  if (check.error) {
    return fail(
      check.error.code === "invalid_credentials"
        ? WRONG_CURRENT_PASSWORD
        : toAuthMessage(check.error),
    );
  }

  const { error } = await db.auth.updateUser({ password: input.newPassword });

  if (error) return fail(toAuthMessage(error));
  return ok(null);
}

/*
* Def: requestPasswordReset
* Desc: Emails a 6-digit reset code. GoTrue answers 200 for an address with no
* account too, so "sent" cannot be used to find out who is registered; only
* the shape and the campus domain are checked here, before a mail slot is spent.
* Return: the address it sent to (not null, which useAsync's run() also
* returns for a failure), or a sentence for a bad address or a rate limit.
*/
export async function requestPasswordReset(
  db: Db,
  input: { email: string },
): Promise<AsyncResult<{ email: string }>> {
  const email = input.email.trim().toLowerCase();

  if (!isValidEmail(email)) return fail("Enter your email address.");
  if (!isCampusEmail(email)) return fail("Use your @my.viu.ca address.");

  const { error } = await db.auth.resetPasswordForEmail(email);

  if (error) return fail(toAuthMessage(error));
  return ok({ email });
}

/*
* Def: confirmPasswordReset
* Desc: Exchanges a reset code for a session, then has the server flag the
* account so the app shows only Choose a new password. If the flag cannot be
* set, the session is dropped: a reset sign-in without the flag would walk
* straight into the app with the old, forgotten password still in place.
* Return: the new session.
*/
export async function confirmPasswordReset(
  db: Db,
  input: { email: string; token: string },
): Promise<AsyncResult<Session>> {
  // Raised before the session exists, so the gate is shut when it arrives.
  setResetPending(true);

  const { data, error } = await db.auth.verifyOtp({
    email: input.email.trim().toLowerCase(),
    token: input.token,
    type: "recovery",
  });

  if (error) {
    setResetPending(false);
    return fail(toAuthMessage(error));
  }
  if (data.session === null) {
    setResetPending(false);
    return fail("That code was accepted but no session came back. Please try again.");
  }

  const flagged = await db.rpc("begin_password_reset");
  if (flagged.error) {
    await db.auth.signOut({ scope: "local" });
    setResetPending(false);
    return fail("We couldn't start your reset. Request a new code and try again.");
  }

  // A correct code proves ownership exactly as a password does.
  markSignedIn();

  return ok(data.session);
}

/*
* Def: setNewPassword
* Desc: Sets a password with no current-password check -- only for a session
* the reset code just proved. The server's trigger clears must_change_password
* when the password changes; the caller refreshes the profile to see it.
* Return: ok(null), or a sentence.
*/
export async function setNewPassword(
  db: Db,
  input: { newPassword: string },
): Promise<AsyncResult<null>> {
  const { error } = await db.auth.updateUser({ password: input.newPassword });

  if (error) return fail(toAuthMessage(error));

  // The server flag is already clear; the caller's profile refresh shows it.
  setResetPending(false);
  return ok(null);
}

/*
* Def: deleteAccount
* Desc: Calls delete_my_account (a soft delete: anonymised, listings down,
* sign-in banned, sessions ended), then signs out on this device only -- the
* server has already ended the session, so a global sign-out would fail. The
* caller removes the avatar file first; only the Storage API can.
* Return: ok(null) once signed out.
*/
export async function deleteAccount(db: Db): Promise<AsyncResult<null>> {
  const { error } = await db.rpc("delete_my_account");

  if (error) return fail(toMessage(error));

  await db.auth.signOut({ scope: "local" });
  clearSignInStamp();

  return ok(null);
}
