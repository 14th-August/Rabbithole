/*
 * Date: 2026-11-16
 * useListingDetailOverlay: everything a screen needs to drive ListingDetailSheet.
 * Used by Discover, Saved, Uploads and the two profile screens.
*/

import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";

import { useAsync } from "./useAsync";
import type { AsyncResult } from "./useAsync";
import { useOverlay } from "@/lib/overlay";
import { openConversation } from "@/lib/queries/conversations";
import { getListingDetail } from "@/lib/queries/listings";
import { supabase } from "@/lib/supabase";
import type { ListingDetail } from "@/types";

/** What a screen needs to render {@link ListingDetailSheet} and nothing more. */
export interface ListingDetailOverlayState {
  /** `null` = nothing selected, or dismissed. */
  selectedListingId: string | null;
  detail: AsyncResult<ListingDetail> | null;

  /** Remounts the sheet -- see the file-level comment on why. */
  sheetResetKey: number;

  /** Opens the sheet for this listing. */
  selectListing: (listingId: string) => void;

  /** Closes the sheet. Wire to ListingDetailSheet's own `onDismiss`. */
  dismiss: () => void;

  handleMessageSeller: () => void;
  /** Closes the sheet and opens the seller's profile -- yours, if it's yours. */
  handleSeeSeller: () => void;
  isSendingMessage: boolean;
  messageError: string | null;
}

/*
* Def: useListingDetailOverlay
* Desc: Holds the selected listing, fetches its detail, creates or reopens the
* seller conversation, and reports to OverlayProvider so the floating bell and
* profile glyphs (outside every screen's own tree) know to step aside while
* the sheet is open. Also remounts the sheet on every return to this screen:
* Message Seller clears `selectedListingId` before navigating to the thread,
* but the underlying @gorhom/bottom-sheet instance can still be mid-close when
* the screen loses focus to that push, stranding it on a blank, half-collapsed
* frame rather than finishing the animation. A fresh instance can't inherit it.
* Return: everything a screen hands to ListingDetailSheet.
*/
export function useListingDetailOverlay(viewerId: string | null): ListingDetailOverlayState {
  const router = useRouter();
  const { setOpen: setOverlayOpen } = useOverlay();
  const messageSeller = useAsync(openConversation);

  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AsyncResult<ListingDetail> | null>(null);
  const [sheetResetKey, setSheetResetKey] = useState(0);
  const isFocused = useIsFocused();

  useEffect(() => {
    setOverlayOpen(selectedListingId !== null);
  }, [selectedListingId, setOverlayOpen]);

  useEffect(() => {
    if (isFocused) setSheetResetKey((key) => key + 1);
  }, [isFocused]);

  useEffect(() => {
    if (selectedListingId === null) {
      setDetail(null);
      return;
    }

    let active = true;
    setDetail(null);

    getListingDetail(supabase, selectedListingId).then((result) => {
      if (active) setDetail(result);
    });

    return () => {
      active = false;
    };
  }, [selectedListingId]);

  function handleMessageSeller() {
    if (viewerId === null || detail?.data == null) return;

    const listingId = detail.data.id;
    const sellerId = detail.data.seller.id;

    messageSeller.run(supabase, listingId, viewerId, sellerId).then((conversationId) => {
      if (conversationId !== null) {
        setSelectedListingId(null);
        router.push({ pathname: "/conversation/[id]", params: { id: conversationId } });
      }
    });
  }

  /*
  * Def: handleSeeSeller
  * Desc: Same order as handleMessageSeller: close the sheet first, since its
  * Modal paints above every pushed screen, then push. Your own listing goes
  * to /profile rather than a stranger's view of yourself.
  * Return: nothing.
  */
  function handleSeeSeller() {
    const sellerId = detail?.data?.seller.id;
    if (sellerId === undefined) return;

    setSelectedListingId(null);
    if (sellerId === viewerId) router.push("/profile");
    else router.push({ pathname: "/user/[id]", params: { id: sellerId } });
  }

  return {
    selectedListingId,
    detail,
    sheetResetKey,
    selectListing: setSelectedListingId,
    dismiss: () => setSelectedListingId(null),
    handleMessageSeller,
    handleSeeSeller,
    isSendingMessage: messageSeller.isPending,
    messageError: messageSeller.error,
  };
}
