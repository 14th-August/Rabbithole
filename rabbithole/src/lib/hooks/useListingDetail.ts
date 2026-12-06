/*
 * Date: 2026-12-05
 * useListingDetail: fetches one listing's detail by id, for ListingDetailSheet.
 * Used by src/app/conversation/[id].tsx's "See details".
*/

import { useEffect, useState } from "react";

import type { AsyncResult } from "./useAsync";
import { getListingDetail } from "@/lib/queries/listings";
import { supabase } from "@/lib/supabase";
import type { ListingDetail } from "@/types";

/*
* Def: useListingDetail
* Desc: Runs getListingDetail whenever `listingId` changes, so a caller opens
* the card by setting an id and closes it by clearing it. The lean half of
* useListingDetailOverlay -- no Message Seller, no overlay registration --
* because a caller already inside the thread needs neither. The result is
* stored with the id it answers, so a stale one reads as loading without a
* setState in the effect body to clear it.
* Return: `null` while loading or with no id; the result once it lands.
*/
export function useListingDetail(listingId: string | null): AsyncResult<ListingDetail> | null {
  const [loaded, setLoaded] = useState<{
    id: string;
    result: AsyncResult<ListingDetail>;
  } | null>(null);

  useEffect(() => {
    if (listingId === null) return;

    let active = true;

    getListingDetail(supabase, listingId).then((result) => {
      if (active) setLoaded({ id: listingId, result });
    });

    return () => {
      active = false;
    };
  }, [listingId]);

  return loaded !== null && loaded.id === listingId ? loaded.result : null;
}
