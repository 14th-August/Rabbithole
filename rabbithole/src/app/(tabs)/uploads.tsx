/*
 * Date: 2026-11-17
 * Uploads -- the /uploads tab. Everything this seller has ever posted, every
 * status included, with renew/remove/edit as the owner actions on the same
 * ListingDetailSheet Discover and Saved already use.
*/

import { useIsFocused, useRouter } from "expo-router";
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { FeedSkeleton } from "@/components/FeedSkeleton";
import { FieldError } from "@/components/FieldError";
import { ListingCard } from "@/components/ListingCard";
import { ListingDetailSheet } from "@/components/ListingDetailSheet";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useListingDetailOverlay, usePaged } from "@/lib/hooks";
import { getMyListings, removeListing, renewListing } from "@/lib/queries/listings";
import { BUCKETS, publicUrl, sweepMessageMediaCleanup } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";
import type { ListingSummary } from "@/types";


/** Primary text. The empty state's heading. */
const TEXT_PRIMARY = "#12161D";

/** Secondary text. The empty state's sentence. */
const TEXT_SECONDARY = "#4C5566";

/** Tertiary text. The pull-to-refresh spinner. */
const TEXT_TERTIARY = "#6B7688";

/** Page gutter, doubled, plus the 16pt column gap between two cards. */
const GRID_INSET = 64;

/*
* Def: Uploads
* Desc: The seller-management screen: every listing ever posted, draft
* through removed, each tappable into the same detail popup Discover and
* Saved use -- but with Renew/Remove/Edit in place of Message Seller, since
* `isOwnListing` is already true for every row here.
* Return: the Uploads screen.
*/
export default function Uploads() {
  const insets = useSafeAreaInsets();
  // The pill floats over this scene: its height, its 8pt lift and a 16pt gap.
  const tabBarHeight = useBottomTabBarHeight();
  const router = useRouter();
  const { width } = useWindowDimensions();

  /* Non-null by the time this mounts -- see saved.tsx's own comment on the
     same guarantee. Listed in the deps below all the same. */
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const feed = usePaged((page) => getMyListings(supabase, viewerId, page), [viewerId]);
  const overlay = useListingDetailOverlay(viewerId);

  // Retries chat media a past removal queued but didn't finish deleting
  // (the app closed mid-sweep, or the network dropped).
  useEffect(() => {
    if (viewerId !== null) void sweepMessageMediaCleanup(supabase);
  }, [viewerId]);

  // Edit lands back here with router.replace, not a push this screen is still
  // mounted under -- nothing else re-triggers usePaged's own fetch, so a
  // saved title or price would sit stale until a manual pull-to-refresh.
  // Skipped on the mount's own first "focused": usePaged already covers that.
  const isFocused = useIsFocused();
  const hasFocusedOnceRef = useRef(false);

  useEffect(() => {
    if (!isFocused) return;

    if (hasFocusedOnceRef.current) feed.refresh();
    hasFocusedOnceRef.current = true;
    // `feed` is a fresh object each render; listing it would refetch forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused]);

  // Not useAsync: its run() resolves to T | null, and T is null for both of
  // these writes -- success and failure would be the same value. Checked
  // against the raw AsyncResult directly instead, the same way
  // useSaveToggle checks saveListing/unsaveListing's own result.
  const [isRenewing, setIsRenewing] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [ownerActionError, setOwnerActionError] = useState<string | null>(null);

  function handleRenew() {
    if (overlay.selectedListingId === null) return;

    setIsRenewing(true);
    setOwnerActionError(null);

    renewListing(supabase, overlay.selectedListingId).then((result) => {
      setIsRenewing(false);

      if (result.error !== null) {
        setOwnerActionError(result.error);
        return;
      }

      overlay.dismiss();
      feed.refresh();
    });
  }

  // Removing is permanent and takes the listing's conversations with it --
  // confirmed before it fires, not after.
  function handleRemove() {
    if (overlay.selectedListingId === null) return;

    Alert.alert(
      "Delete this listing?",
      "All conversations with this item will also be deleted. Are you sure you want to delete this item?",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: doRemove },
      ],
    );
  }

  function doRemove() {
    if (overlay.selectedListingId === null) return;

    setIsRemoving(true);
    setOwnerActionError(null);

    removeListing(supabase, overlay.selectedListingId).then((result) => {
      setIsRemoving(false);

      if (result.error !== null) {
        setOwnerActionError(result.error);
        return;
      }

      overlay.dismiss();
      feed.refresh();
    });
  }

  // Never flex: 1 on a card. With numColumns={2} an odd item count leaves one
  // card alone on the last row, and flex stretches it to the full width.
  const cardWidth = (width - GRID_INSET) / 2;

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Uploads" />

      <UploadsBody
        feed={feed}
        cardWidth={cardWidth}
        bottomInset={tabBarHeight + insets.bottom + 24}
        onPost={() => router.push("/create")}
        onSelectListing={overlay.selectListing}
      />

      <ListingDetailSheet
        key={overlay.sheetResetKey}
        listingId={overlay.selectedListingId}
        detail={overlay.detail?.data ?? null}
        isLoading={overlay.selectedListingId !== null && overlay.detail === null}
        error={overlay.detail?.error ?? null}
        imageUrls={(overlay.detail?.data?.images ?? [])
          .map((image) => publicUrl(supabase, BUCKETS.listingImages, image.storage_path))
          .filter((url): url is string => url !== null)}
        sellerAvatarUrl={publicUrl(supabase, BUCKETS.avatars, overlay.detail?.data?.seller.avatar_path ?? null)}
        viewerId={viewerId}
        onDismiss={overlay.dismiss}
        onSeeSeller={overlay.handleSeeSeller}
        onMessageSeller={overlay.handleMessageSeller}
        isSendingMessage={overlay.isSendingMessage}
        messageError={overlay.messageError}
        onEdit={
          overlay.selectedListingId === null
            ? undefined
            : () => {
                // Dismiss first -- this Modal paints above every screen,
                // pushed ones included, so leaving it open strands it on
                // top of the edit form rather than closing behind it.
                const listingId = overlay.selectedListingId!;
                overlay.dismiss();
                router.push({ pathname: "/edit/[id]", params: { id: listingId } });
              }
        }
        onRenew={handleRenew}
        isRenewing={isRenewing}
        onRemove={handleRemove}
        isRemoving={isRemoving}
        ownerActionError={ownerActionError}
      />
    </View>
  );
}

/** What {@link UploadsBody} needs to pick a state and render it. */
interface UploadsBodyProps {
  feed: ReturnType<typeof usePaged<ListingSummary>>;
  cardWidth: number;
  bottomInset: number;
  onPost: () => void;
  onSelectListing: (listingId: string) => void;
}

/*
* Def: UploadsBody
* Desc: Picks one of the states this list owes: loading, error, empty, or
* the grid. Same branch order Saved and Discover both use, for the same
* reason -- a refresh stays inside the list, because unmounting it takes
* the RefreshControl with it mid-gesture.
* Return: whichever state applies.
*/
function UploadsBody({ feed, cardWidth, bottomInset, onPost, onSelectListing }: UploadsBodyProps) {
  if (feed.isLoading) return <FeedSkeleton cardWidth={cardWidth} />;

  if (feed.isRefreshing && feed.items.length === 0) {
    return <FeedSkeleton cardWidth={cardWidth} />;
  }

  if (feed.error !== null && feed.items.length === 0) {
    return (
      <View style={styles.state}>
        <FieldError message={feed.error} />
        <Button label="Try again" onPress={feed.refresh} style={styles.stateAction} />
      </View>
    );
  }

  if (feed.items.length === 0) {
    return (
      <View style={styles.state}>
        <Text style={styles.stateTitle}>Nothing posted yet</Text>
        <Text style={styles.stateBody}>
          Listings you post will show up here, including drafts and ones that have expired.
        </Text>
        <Button label="Post a listing" onPress={onPost} style={styles.stateAction} />
      </View>
    );
  }

  return (
    <FlatList
      data={feed.isRefreshing ? [] : feed.items}
      keyExtractor={(listing) => listing.id}
      numColumns={2}
      columnWrapperStyle={styles.row}
      contentContainerStyle={[styles.grid, { paddingBottom: bottomInset }]}
      refreshControl={
        <RefreshControl
          refreshing={feed.isRefreshing}
          onRefresh={feed.refresh}
          tintColor={styles.refreshSpinner.color}
          colors={[styles.refreshSpinner.color]}
        />
      }
      renderItem={({ item }) => (
        <ListingCard
          listing={item}
          imageUrl={publicUrl(
            supabase,
            BUCKETS.listingImages,
            item.primary_image?.storage_path ?? null,
          )}
          cardWidth={cardWidth}
          // Always: this list spans every campus, so the line is never the
          // redundancy it is on a campus-narrowed feed.
          showCampus
          onPress={() => onSelectListing(item.id)}
        />
      )}
      ListEmptyComponent={
        feed.isRefreshing ? <FeedSkeleton cardWidth={cardWidth} inset={false} /> : undefined
      }
      onEndReached={feed.loadMore}
      onEndReachedThreshold={0.5}
      ListFooterComponent={
        feed.error !== null ? (
          <View style={styles.footer}>
            <FieldError message={feed.error} />
            <Button label="Try again" onPress={feed.refresh} style={styles.stateAction} />
          </View>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Unpainted: the tab scene behind it is white.
  },
  refreshSpinner: {
    color: TEXT_TERTIARY,
  },
  grid: {
    paddingTop: 8,
    paddingHorizontal: 24,
    gap: 16,
  },
  row: {
    gap: 16,
  },
  state: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  stateTitle: {
    fontSize: 20,
    lineHeight: 26,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_600SemiBold",
    letterSpacing: -0.2,
    color: TEXT_PRIMARY,
  },
  stateBody: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
    marginTop: 8,
  },
  stateAction: {
    marginTop: 24,
  },
  footer: {
    alignItems: "center",
    paddingTop: 16,
  },
});
