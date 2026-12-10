/*
 * Date: 2026-10-28
 * AuthProvider: who is signed in. useSession and SessionProvider.
 * Used by the root layout, mounted once; signing in and out belongs to auth.ts.
*/

import type { Session } from "@supabase/supabase-js";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { MyProfile } from "@/types";

import { getMyProfile } from "../queries/profiles";
import { getResetPending, subscribeResetPending } from "./resetPending";
import { isSessionStale } from "./sessionAge";
import { supabase } from "../supabase";

/** What {@link useSession} returns. */
interface SessionState {
  /** The raw Supabase session, or `null` when signed out. */
  session: Session | null;

  /**
   * The signed-in user's own profile, read through the `my_profile` view.
   *
   * Can be `null` even when `session` is set — briefly while it loads, and
   * between signup and email confirmation.
   */
  profile: MyProfile | null;

  /**
   * `true` until the stored session has been read from disk.
   *
   * Routing on `session` before this flips bounces an already-signed-in user to
   * the sign-in screen for a frame, because the read is asynchronous.
   */
  isLoading: boolean;

  /**
   * Whether the account's email has been confirmed.
   *
   * Explicit rather than assumed: "has a session" and "has proven they own a VIU
   * address" are different claims.
   */
  isVerified: boolean;

  /** Signed in, and the first profile read for this user hasn't answered.
   *  The root layout waits on it so the reset gate never opens a frame late. */
  isProfileLoading: boolean;

  /** A password reset is under way: the app shows only Choose a new password.
   *  The server flag, or the moment between redeeming a code and setting it. */
  mustChangePassword: boolean;

  /** Re-reads the profile -- after an edit, so every screen shows it at once. */
  refreshProfile: () => void;
}

/** A profile read, tagged with the user it was read for. */
interface LoadedProfile {
  userId: string;
  profile: MyProfile | null;
}

const SessionContext = createContext<SessionState | undefined>(undefined);

/*
* Def: useSession
* Desc: Reads the current session from context. Throws outside a
* SessionProvider -- a wiring mistake, not a runtime condition to handle.
* Return: the session state.
*/
export function useSession(): SessionState {
  const state = useContext(SessionContext);

  if (state === undefined) {
    throw new Error("useSession must be used inside a <SessionProvider>.");
  }

  return state;
}

/*
* Def: SessionProvider
* Desc: Provides session state to the tree. Mount once, in the root layout.
* Return: the provider element wrapping `children`.
*/
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState<LoadedProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileReloadKey, setProfileReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    // Read the persisted session first so a returning user is not shown the
    // signed-out UI while the token loads from disk.
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;

      // A refresh token outlives the five-day policy on its own, so ending the
      // session here is what makes the policy real. Scope is `local` because the
      // rule is about this device, and a local sign-out needs no network.
      if (data.session !== null && isSessionStale()) {
        void supabase.auth.signOut({ scope: "local" });
        setSession(null);
        setIsLoading(false);
        return;
      }

      setSession(data.session);
      setIsLoading(false);
    });

    // Covers what a one-shot read cannot: another tab signing out, a refresh
    // failing, an OTP verification completing on this device.
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setIsLoading(false);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (userId === null) return;

    // The tag on `loaded` already keeps a stale read off the screen; this just
    // skips the pointless write when the user changes mid-flight.
    let active = true;

    // Through the query layer, not around it. Inline here it bypassed
    // `toMessage`, so a failure printed a raw PostgREST string and left
    // `profile` null — indistinguishable from an account with no row yet.
    getMyProfile(supabase).then(({ data, error }) => {
      if (!active) return;

      if (error !== null) {
        // The session is still valid; only the profile failed. Screens render
        // their own fallbacks rather than the app failing whole.
        console.warn("Failed to load profile:", error);
        setLoaded({ userId, profile: null });
        return;
      }

      // A deleted account's sign-in is banned server-side, but a session
      // issued before that can outlive it on this device. End it here.
      if (data !== null && data.status === "deleted") {
        void supabase.auth.signOut({ scope: "local" });
        return;
      }

      setLoaded({ userId, profile: data });
    });

    return () => {
      active = false;
    };
  }, [userId, profileReloadKey]);

  // Derived, not stored: tagging the read with its user means sign-out and
  // user-switch clear the profile on render, instead of an effect writing
  // `null` and cascading a render.
  const profile = loaded?.userId === userId ? loaded.profile : null;
  const isResetPending = useSyncExternalStore(subscribeResetPending, getResetPending);

  const value: SessionState = {
    session,
    profile,
    isLoading,
    isVerified: session?.user.email_confirmed_at != null,
    isProfileLoading: userId !== null && loaded?.userId !== userId,
    mustChangePassword: userId !== null && (isResetPending || profile?.must_change_password === true),
    refreshProfile: () => setProfileReloadKey((key) => key + 1),
  };

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
