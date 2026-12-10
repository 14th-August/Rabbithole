/*
 * Date: 2026-12-10
 * useProfilePage: a profile, its active-listing count and its listings, loaded together.
 * Used by src/app/profile.tsx and src/app/user/[id].tsx.
*/

import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";

import { countSellerActiveListings, getSellerActiveListings } from "@/lib/queries/listings";
import { getMyProfile, getPublicProfile } from "@/lib/queries/profiles";
import type { Db } from "@/lib/supabase";
import type { ListingSummary, PublicProfile } from "@/types";

/** One load, tagged with the user it was for. */
interface Loaded {
  userId: string;
  profile: PublicProfile | null;
  availableCount: number;
  listings: ListingSummary[];
  error: string | null;
}

/** What {@link useProfilePage} returns. */
export interface ProfilePageState {
  /** `null` while loading, on error, or for an unknown id. */
  profile: PublicProfile | null;
  availableCount: number;
  listings: ListingSummary[];
  isLoading: boolean;
  error: string | null;
  /** Loaded, and missing or not active: suspended, banned or deleted. */
  isUnavailable: boolean;
  retry: () => void;
}

/*
* Def: useProfilePage
* Desc: The three reads run in parallel -- none depends on another. Your own
* profile reads my_profile (fresh after an edit, and it carries your
* last_active_at whatever your privacy setting); anyone else's reads
* public_profiles. Reloads on regaining focus, so returning from Edit Profile
* or from a listing you just changed shows the change.
* Return: the page state.
*/
export function useProfilePage(db: Db, userId: string | null, isSelf: boolean): ProfilePageState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const isFocused = useIsFocused();

  useEffect(() => {
    if (userId === null || !isFocused) return;
    let active = true;

    Promise.all([
      isSelf ? getMyProfile(db) : getPublicProfile(db, userId),
      countSellerActiveListings(db, userId),
      getSellerActiveListings(db, userId),
    ]).then(([profile, count, listings]) => {
      if (!active) return;
      setLoaded({
        userId,
        profile: profile.data,
        availableCount: count.data ?? 0,
        listings: listings.data?.items ?? [],
        // The profile is the page; a failed count or list degrades, not fails.
        error: profile.error,
      });
    });

    return () => {
      active = false;
    };
  }, [db, userId, isSelf, isFocused, reloadKey]);

  const current = loaded !== null && loaded.userId === userId ? loaded : null;
  const profile = current?.profile ?? null;

  return {
    profile,
    availableCount: current?.availableCount ?? 0,
    listings: current?.listings ?? [],
    isLoading: current === null,
    error: current?.error ?? null,
    isUnavailable:
      current !== null && current.error === null && (profile === null || profile.status !== "active"),
    retry: () => {
      setLoaded(null);
      setReloadKey((key) => key + 1);
    },
  };
}
