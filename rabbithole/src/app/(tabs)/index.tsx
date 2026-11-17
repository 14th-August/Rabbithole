/*
 * Date: 2026-11-02
 * Discover -- the browse feed at "/", and the tab the app opens on.
 * Reads getListingFeed and renders it as a two-column grid of listing cards.
*/

import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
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
import { FilterSheet, type CampusFilter } from "@/components/FilterSheet";
import { ListingCard } from "@/components/ListingCard";
import { ListingDetailSheet } from "@/components/ListingDetailSheet";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SearchField } from "@/components/SearchField";
import { type SelectOption } from "@/components/Select";
import { useAsync, usePaged, type AsyncResult } from "@/lib/hooks";
import { getCategories } from "@/lib/queries/categories";
import { openConversation } from "@/lib/queries/conversations";
import {
  getListingDetail,
  getListingFeed,
  getMaxListingPrice,
  type FeedSort,
} from "@/lib/queries/listings";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";
import type { Category, ListingDetail, ListingSummary } from "@/types";

/** Page background. */
const SURFACE_PAGE = "#F7F8FA";

/** Primary text. The empty state's heading. */
const TEXT_PRIMARY = "#12161D";

/** Secondary text. The empty state's sentence. */
const TEXT_SECONDARY = "#4C5566";

/** Tertiary text. The pull-to-refresh spinner. */
const TEXT_TERTIARY = "#6B7688";

/** Page gutter, doubled, plus the 16pt column gap between two cards. */
const GRID_INSET = 64;

/*
* Def: toCategoryOptions
* Desc: The whole two-level taxonomy as sheet rows -- each parent followed by
* its children, which carry depth 1 so the flat list reads as a tree. Both
* levels are selectable because listings sit on the leaves: filing is done at
* Biology, not at Textbooks. The "All categories" entry is not here; it maps to
* `null` rather than an id, so FilterSheet renders it itself.
* Return: one option per category, parents in `position` order.
*/
function toCategoryOptions(rows: readonly Category[]): SelectOption<string>[] {
  const parents = rows.filter((row) => row.parent_category_id === null);

  return parents.flatMap((parent) => [
    { value: parent.id, label: parent.name },
    ...rows
      .filter((row) => row.parent_category_id === parent.id)
      .map((child) => ({ value: child.id, label: child.name, depth: 1 })),
  ]);
}

/*
* Def: categoryIdsFor
* Desc: The ids a chosen category should match. Choosing a parent has to mean
* "this and its children" -- nothing is filed under Textbooks itself, so an
* exact match on it returns an empty feed.
* Return: the chosen id plus any children, or undefined for every category.
*/
function categoryIdsFor(
  categoryId: string | null,
  rows: readonly Category[],
): readonly string[] | undefined {
  if (categoryId === null) return undefined;

  const children = rows
    .filter((row) => row.parent_category_id === categoryId)
    .map((row) => row.id);

  return [categoryId, ...children];
}

/*
* Def: Discover
* Desc: The browse feed. Holds the four filters, asks usePaged for a page of
* listings, and hands the result to FeedBody. Reads the session for one value,
* the viewer id the feed hides its own listings by.
* Return: the Discover screen.
*/
export default function Discover() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width } = useWindowDimensions();

  const [campus, setCampus] = useState<CampusFilter>("all");
  const [categoryId, setCategoryId] = useState<string | null>(null);

  // Price and recency share this one slot, which is what makes them exclusive:
  // the sheet shows them as two rows, but choosing in either writes here.
  const [sort, setSort] = useState<FeedSort>("newest");

  // Whole dollars. null is no cap at all; 0 is a real choice meaning free only.
  const [maxPrice, setMaxPrice] = useState<number | null>(null);

  // The debounced, committed query from SearchField. "" is no search at all.
  const [search, setSearch] = useState("");

  // SearchField owns its own text so keystrokes render with no lag, which
  // means clearing `search` from out here can't reach the box the normal way
  // -- there is no prop for it to read a reset from. Changing `key` remounts
  // it instead, the one external way to reset a component's own local state.
  const [searchResetKey, setSearchResetKey] = useState(0);

  // null while the first read is in flight, so the sheet can tell "loading"
  // from "none". Same shape create.tsx uses for its category Select.
  const [categories, setCategories] = useState<AsyncResult<Category[]> | null>(null);

  // The slider's ceiling, in whole dollars. null until the read lands.
  const [priceCeiling, setPriceCeiling] = useState<number | null>(null);

  // null = nothing selected, or dismissed. Drives ListingDetailSheet's own
  // present()/dismiss().
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AsyncResult<ListingDetail> | null>(null);

  /* `(tabs)` renders only inside <Stack.Protected guard={isSignedIn}> in
     src/app/_layout.tsx, behind BootScreen while the stored token is read, so
     `session` is already non-null by the time this mounts. viewerId therefore
     never changes mid-session, which is what makes it safe in the deps below. */
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const messageSeller = useAsync(openConversation);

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

  /*
  * Def: handleMessageSeller
  * Desc: Creates, or reopens, the thread for the selected listing and
  * navigates to it. Guards on the detail actually having landed -- the
  * button is hidden while it hasn't, but a stray call before that should
  * still no-op rather than send undefined ids.
  * Return: nothing.
  */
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

  useEffect(() => {
    let active = true;

    // The whole tree, not just the top level: the sheet offers both levels
    // because listings are filed on the leaves.
    getCategories(supabase).then((result) => {
      if (active) setCategories(result);
    });

    // Rounded up, so the dearest listing is reachable at the top of the slider
    // rather than sitting a few cents past it.
    getMaxListingPrice(supabase).then((result) => {
      if (active) setPriceCeiling(Math.ceil((result.data ?? 0) / 100));
    });

    return () => {
      active = false;
    };
  }, []);

  /* usePaged returns { items, isLoading, isRefreshing, isLoadingMore, error,
     hasMore, loadMore, refresh }. Listing the filters as its deps is the whole
     refetch mechanism: changing one clears items, resets hasMore and sets page
     back to 0, and that page change is what re-runs the fetch. A filter missing
     from the deps appends its results to the previous filter's list.
     One object with explicit undefineds rather than a branch per filter, which
     was readable at one optional filter and is four cases at two. */
  const feed = usePaged(
    (page) =>
      getListingFeed(supabase, {
        page,
        sort,
        campus: campus === "all" ? undefined : campus,
        // Derived from the loaded tree rather than listed in the deps: a
        // category can only be chosen from the sheet, which has no rows until
        // the tree has landed, so this is never stale when it is non-null.
        categoryIds: categoryIdsFor(categoryId, categories?.data ?? []),
        // Dollars in, cents out. `?? undefined` rather than `|| undefined`:
        // a cap of 0 is free-only and must survive the conversion.
        maxPriceCents: maxPrice === null ? undefined : maxPrice * 100,
        excludeSellerId: viewerId ?? undefined,
        search: search === "" ? undefined : search,
      }),
    [campus, categoryId, sort, maxPrice, viewerId, search],
  );

  const isFiltered =
    campus !== "all" ||
    categoryId !== null ||
    sort !== "newest" ||
    maxPrice !== null ||
    search !== "";

  /*
  * Def: resetFilters
  * Desc: Put all four sheet rows back to their defaults at once. The sheet's
  * own Reset calls this directly -- it visually owns four rows, and
  * shouldn't silently wipe search text the user is still looking at.
  * Return: nothing.
  */
  function resetFilters() {
    setCampus("all");
    setCategoryId(null);
    setSort("newest");
    setMaxPrice(null);
  }

  /*
  * Def: clearAllFilters
  * Desc: The empty state's "Clear filters" button is a different promise than
  * the sheet's Reset: it has to clear everything that could be causing zero
  * results, search included, or pressing it leaves the page exactly as broken.
  * Return: nothing.
  */
  function clearAllFilters() {
    resetFilters();
    setSearch("");
    setSearchResetKey((key) => key + 1);
  }

  // Never flex: 1 on a card. With numColumns={2} an odd item count leaves one
  // card alone on the last row, and flex stretches it to the full width.
  const cardWidth = (width - GRID_INSET) / 2;

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Discover">
        {/* Pinned with the title: a filter you must scroll up to reach, on the
            screen whose job is filtering, is the wrong way round. */}
        <View style={styles.controls}>
          <FilterSheet
            campus={campus}
            onCampusChange={setCampus}
            categoryId={categoryId}
            categoryOptions={toCategoryOptions(categories?.data ?? [])}
            isLoadingCategories={categories === null}
            // The error doubles as the empty message, the way create.tsx
            // already channels it through Select's emptyMessage.
            categoriesEmptyMessage={categories?.error ?? "No categories available"}
            onCategoryChange={setCategoryId}
            sort={sort}
            onSortChange={setSort}
            priceCeiling={priceCeiling}
            maxPrice={maxPrice}
            onMaxPriceChange={setMaxPrice}
            onReset={resetFilters}
          />

          <SearchField key={searchResetKey} onSearch={setSearch} />
        </View>
      </ScreenHeader>

      <FeedBody
        feed={feed}
        campus={campus}
        isFiltered={isFiltered}
        cardWidth={cardWidth}
        bottomInset={insets.bottom + 20}
        onReset={clearAllFilters}
        onPost={() => router.push("/create")}
        onSelectListing={setSelectedListingId}
      />

      <ListingDetailSheet
        listingId={selectedListingId}
        detail={detail?.data ?? null}
        isLoading={selectedListingId !== null && detail === null}
        error={detail?.error ?? null}
        imageUrls={(detail?.data?.images ?? [])
          .map((image) => publicUrl(supabase, BUCKETS.listingImages, image.storage_path))
          .filter((url): url is string => url !== null)}
        viewerId={viewerId}
        onDismiss={() => setSelectedListingId(null)}
        onMessageSeller={handleMessageSeller}
        isSendingMessage={messageSeller.isPending}
        messageError={messageSeller.error}
      />
    </View>
  );
}

/** What {@link FeedBody} needs to pick a state and render it. */
interface FeedBodyProps {
  feed: ReturnType<typeof usePaged<ListingSummary>>;
  campus: CampusFilter;

  /** Whether any of the four filters is off its default. Drives the empty copy. */
  isFiltered: boolean;

  cardWidth: number;
  bottomInset: number;
  onReset: () => void;
  onPost: () => void;
  onSelectListing: (id: string) => void;
}

/*
* Def: FeedBody
* Desc: Picks one of the states every data screen owes: loading, error, empty,
* or the grid. Branching here rather than through ListEmptyComponent lets the
* non-grid states share one centred layout. A refresh is the exception and
* stays inside the list, because unmounting the list takes the RefreshControl
* with it mid-gesture.
* Return: whichever state applies.
*/
function FeedBody({
  feed,
  campus,
  isFiltered,
  cardWidth,
  bottomInset,
  onReset,
  onPost,
  onSelectListing,
}: FeedBodyProps) {
  if (feed.isLoading) return <FeedSkeleton cardWidth={cardWidth} />;

  // A refresh that started from an empty feed -- the error retry -- has no list
  // worth keeping mounted, so it gets the plain skeleton as well.
  if (feed.isRefreshing && feed.items.length === 0) {
    return <FeedSkeleton cardWidth={cardWidth} />;
  }

  // Only when nothing is on screen. A failure on page three keeps the pages
  // that worked and reports itself in the footer instead.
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
        <Text style={styles.stateTitle}>Nothing here yet</Text>
        <Text style={styles.stateBody}>
          {/* Narrowed means the feed is not empty, only this view of it -- so
              the copy must not claim the campus has nothing on it. Which filter
              is responsible is not worth guessing at; clearing all four is. */}
          {isFiltered
            ? "No listings match these filters right now."
            : "When students post textbooks and second-hand items, they will show up here."}
        </Text>
        <Button
          label={isFiltered ? "Clear filters" : "Post a listing"}
          onPress={isFiltered ? onReset : onPost}
          style={styles.stateAction}
        />
      </View>
    );
  }

  return (
    <FlatList
      // Emptied for the length of a refresh so the skeleton stands in for the
      // rows. The list stays mounted either way, which is what keeps the
      // RefreshControl alive for the whole gesture.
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
          // Redundant once the feed is narrowed -- the filter glyph already
          // says which campus you are looking at.
          showCampus={campus === "all"}
          onPress={() => onSelectListing(item.id)}
        />
      )}
      ListEmptyComponent={
        feed.isRefreshing ? (
          <FeedSkeleton cardWidth={cardWidth} inset={false} />
        ) : undefined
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
    backgroundColor: SURFACE_PAGE,
  },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 8,
  },
  refreshSpinner: {
    // Read by RefreshControl's `tintColor` and `colors` props. Tertiary, so the
    // spinner sits as far back as the skeleton it hands over to.
    color: TEXT_TERTIARY,
  },
  grid: {
    paddingTop: 8,
    paddingHorizontal: 24,
    // Applies between the row wrappers, so this is the row gap.
    gap: 16,
  },
  row: {
    // FlatList composes columnWrapperStyle over its own {flexDirection: 'row'},
    // so this is redundant there -- but FeedSkeleton reuses this style on a
    // plain View, where React Native defaults to column and the cards stack.
    flexDirection: "row",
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
    fontWeight: "600",
    letterSpacing: -0.2,
    color: TEXT_PRIMARY,
  },
  stateBody: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "400",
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
