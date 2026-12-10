/*
 * Date: 2026-11-03
 * Saved -- the /saved tab. The listings this viewer has bookmarked.
 * Reads getSavedListings and renders the same two-column grid Discover does.
*/

import { useIsFocused, useRouter } from "expo-router";
import { useBottomTabBarHeight } from "expo-router/js-tabs";
import { useEffect, useRef } from "react";
import {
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
import { getSavedListings } from "@/lib/queries/saved";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { useSaves } from "@/lib/saves";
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
* Def: Saved
* Desc: The bookmarked listings. No filter and no search: this list is already
* narrow by construction, so ScreenHeader is used with no children, the way
* Create does, since there are no controls to pin under the title.
* Return: the Saved screen.
*/
export default function Saved() {
  const insets = useSafeAreaInsets();
  // The pill floats over this scene: its height, its 8pt lift and a 16pt gap.
  const tabBarHeight = useBottomTabBarHeight();
  const router = useRouter();
  const { width } = useWindowDimensions();

  /* Non-null by the time this mounts -- `(tabs)` renders only inside
     <Stack.Protected guard={isSignedIn}>, behind BootScreen while the stored
     token is read. Listed in the deps below all the same, so the list is not
     one user's rows shown to the next. */
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  /* No user id passed: `is_saved` is computed inside the view from the
     caller's own auth.uid(), so the query already knows who is asking. */
  const feed = usePaged((page) => getSavedListings(supabase, page), [viewerId]);

  /* This list's membership is the one thing the shared override map cannot
     keep honest: unsaving from Discover leaves a row here that no longer
     belongs, and saving there leaves one missing. Both need a re-query.

     Gated on the write counter rather than running on every focus, so
     switching tabs having changed nothing costs no round trip. useIsFocused
     with primitive deps rather than useFocusEffect, whose callback identity
     would have to be stable -- and the repo forbids hand-memoising it. */
  const saves = useSaves();
  const isFocused = useIsFocused();
  const overlay = useListingDetailOverlay(viewerId);

  // A ref, not state: nothing renders from it, and setting state in the effect
  // below would cascade a render for bookkeeping no one looks at.
  const seenVersion = useRef(saves.version);

  useEffect(() => {
    if (!isFocused || saves.version === seenVersion.current) return;

    seenVersion.current = saves.version;
    feed.refresh();
    // `feed` is a fresh object each render; listing it would refetch forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocused, saves.version]);

  // Never flex: 1 on a card. With numColumns={2} an odd item count leaves one
  // card alone on the last row, and flex stretches it to the full width.
  const cardWidth = (width - GRID_INSET) / 2;

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Saved" />

      <SavedBody
        feed={feed}
        cardWidth={cardWidth}
        bottomInset={tabBarHeight + insets.bottom + 24}
        onBrowse={() => router.push("/")}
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
      />
    </View>
  );
}

/** What {@link SavedBody} needs to pick a state and render it. */
interface SavedBodyProps {
  feed: ReturnType<typeof usePaged<ListingSummary>>;
  cardWidth: number;
  bottomInset: number;
  onBrowse: () => void;
  onSelectListing: (listingId: string) => void;
}

/*
* Def: SavedBody
* Desc: Picks one of the states this list owes: loading, error, empty, or the
* grid. The same branch order Discover uses, and for the same reason -- a
* refresh stays inside the list, because unmounting it takes the
* RefreshControl with it mid-gesture.
* Return: whichever state applies.
*/
function SavedBody({ feed, cardWidth, bottomInset, onBrowse, onSelectListing }: SavedBodyProps) {
  if (feed.isLoading) return <FeedSkeleton cardWidth={cardWidth} />;

  // A refresh that started from an empty list has nothing worth keeping
  // mounted, so it gets the plain skeleton as well.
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
        {/* 20/26/600, not the screen-title 24/30/700 -- that size is already
            spent on the pinned "Saved" above. */}
        <Text style={styles.stateTitle}>Nothing saved yet</Text>
        <Text style={styles.stateBody}>
          Tap the heart on a listing and it will be waiting for you here.
        </Text>
        <Button label="Browse listings" onPress={onBrowse} style={styles.stateAction} />
      </View>
    );
  }

  return (
    <FlatList
      // Emptied for the length of a refresh so the skeleton stands in for the
      // rows, while the list itself stays mounted to hold the RefreshControl.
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
          // Resolved here, not in the card: publicUrl needs the client, and a
          // component reaching into queries/ is a screen wearing the wrong hat.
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
    // Read by RefreshControl's `tintColor` and `colors` props.
    color: TEXT_TERTIARY,
  },
  grid: {
    paddingTop: 8,
    paddingHorizontal: 24,
    // Applies between the row wrappers, so this is the row gap.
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
