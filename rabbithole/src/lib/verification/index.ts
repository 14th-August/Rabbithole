/*
 * Date: 2026-10-28
 * Barrel file for verification functions.
*/

export {
  changePassword,
  confirmPasswordReset,
  confirmSignUp,
  deleteAccount,
  isUsernameAvailable,
  requestPasswordReset,
  resendSignUpCode,
  RESEND_COOLDOWN_SECONDS,
  setNewPassword,
  signIn,
  signOut,
  signUp,
  WRONG_CURRENT_PASSWORD,
} from "./auth";
export type { SignInOutcome } from "./auth";

export { SessionProvider, useSession } from "./AuthProvider";

// Only the policy constant is public. markSignedIn, clearSignInStamp and
// isSessionStale stay internal -- a screen calling them directly would be
// writing auth policy from the UI layer.
export { MAX_SESSION_AGE_DAYS } from "./sessionAge";

export { consumeWelcome, markWelcomePending } from "./welcome";

export { isCampusEmail, isValidEmail, PASSWORD_MIN, validateUsername } from "./validation";
