/*
 * Date: 2026-11-03
 * useSaveToggle: the heart's state and its write, shared by two grids.
 * Used by src/app/(tabs)/index.tsx and src/app/(tabs)/saved.tsx.
*/

import { useState } from "react";

import { saveListing, unsaveListing } from "@/lib/queries/saved";
import type { Db } from "@/lib/supabase";
import type { ListingSummary } from "@/types";

/*
* Def: What useSaveToggle hands back to a grid.
* Desc: Two readers for one card, the action, and the error channel. `isSaved`
* takes the whole listing rather than an id because the row carries the server's
* answer, which is the fallback when this hook has nothing to say about it.
* Return: n/a, a type.
*/
export interface SaveToggle {
  isSaved: (listing: ListingSummary) => boolean;
  isPending: (listingId: string) => boolean;
  toggle: (listing: ListingSummary) => void;

  /**
   * Bumped once per write that actually landed.
   *
   * A list whose membership depends on saves compares this against the value
   * it last read at, so returning to a tab where nothing changed costs no
   * round trip. A counter, not a boolean, so two writes in a row both register.
   */
  version: number;

  /** A sentence to show, or null. Set when a write failed and was rolled back. */
  error: string | null;
  clearError: () => void;
}

/*
* Def: useSaveToggle
* Desc: Holds a per-listing override of the view's `is_saved`, so a tapped heart
* fills before the round trip finishes and the server's value stays
* authoritative everywhere it has not been touched. Overrides rather than a
* refetch because usePaged can only replace a whole page -- re-querying to flip
* one heart would reorder the grid under the finger.
* Return: a SaveToggle for the cards to read and call.
*/
export function useSaveToggle(db: Db, viewerId: string | null): SaveToggle {
  // listing id -> what this session believes, overriding the row's is_saved.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  // listing ids with a write in flight. Not a boolean: two cards can be mid
  // write at once, and each heart reports only its own.
  const [pending, setPending] = useState<Record<string, true>>({});

  const [error, setError] = useState<string | null>(null);

  // Only writes that landed bump this; a rolled-back one leaves the lists
  // alone, because nothing in the database changed for them to catch up with.
  const [version, setVersion] = useState(0);

  function isSaved(listing: ListingSummary): boolean {
    return overrides[listing.id] ?? listing.is_saved;
  }

  function isPending(listingId: string): boolean {
    return pending[listingId] === true;
  }

  /*
  * Def: toggle
  * Desc: Flips the heart, then writes. A failure puts the heart back, because
  * an optimistic control that keeps a state the database refused is lying.
  * Return: nothing.
  */
  function toggle(listing: ListingSummary) {
    // Signed out, or already writing this one -- a second tap mid-flight would
    // race its own round trip and settle on whichever landed last.
    if (viewerId === null || isPending(listing.id)) return;

    const next = !isSaved(listing);

    setOverrides((previous) => ({ ...previous, [listing.id]: next }));
    setPending((previous) => ({ ...previous, [listing.id]: true }));
    setError(null);

    const write = next
      ? saveListing(db, viewerId, listing.id)
      : unsaveListing(db, listing.id);

    write.then((result) => {
      setPending((previous) => {
        const rest = { ...previous };
        delete rest[listing.id];
        return rest;
      });

      if (result.error !== null) {
        setError(result.error);
        setOverrides((previous) => ({ ...previous, [listing.id]: !next }));
        return;
      }

      setVersion((n) => n + 1);
    });
  }

  function clearError() {
    setError(null);
  }

  // No useCallback: reactCompiler is enabled and hand-memoising defeats it.
  return { isSaved, isPending, toggle, version, error, clearError };
}
