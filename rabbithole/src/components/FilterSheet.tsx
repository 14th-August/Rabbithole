/*
 * Date: 2026-11-02
 * FilterSheet: the funnel trigger, and the drill-down sheet behind it.
 * Used by the Discover feed in src/app/(tabs)/index.tsx.
*/

import { Host, Slider } from "@expo/ui";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { type SelectOption } from "@/components/Select";
// Type-only: the sort union is the query layer's vocabulary, and erasing at
// compile time means no query code is pulled into a component.
import type { FeedSort } from "@/lib/queries/listings";
import { formatCampus, formatPrice } from "@/lib/utils";
import type { Campus } from "@/types";

/** How long the slider must rest before the feed refetches. SearchField's 250. */
const PRICE_DEBOUNCE_MS = 250;

/** The darkened brand blue a selected tab wears. A chosen row matches it. */
const BRAND_SELECTED = "#023b8b";

/** Brand blue. The Reset action, which reads as a link rather than a button. */
const BRAND = "#0165F2";

/** The sunken input fill, matching `Field` at rest. */
const SURFACE_SUNKEN = "#EFF1F5";

/** Card white. The sheet's own surface, against the dimmed page. */
const SURFACE = "#FFFFFF";

/** Hairline between rows in the sheet. */
const HAIRLINE = "#E2E6ED";

/** Primary text. Row labels and the sheet heading. */
const TEXT_PRIMARY = "#12161D";

/** Tertiary text. A row's current value, and the chevrons. */
const TEXT_TERTIARY = "#6B7688";

/**
 * The campus filter's value.
 *
 * `"all"` is the default and means no narrowing. Lives here rather than on the
 * screen because this component owns the campus option list.
 */
export type CampusFilter = Campus | "all";

/** Which panel the sheet is showing. `root` is the overview. */
type Panel = "root" | "campus" | "category" | "sort";

/** Campus order, as the Postgres enum declares it. */
const CAMPUSES: readonly Campus[] = [
  "nanaimo",
  "cowichan",
  "powell_river",
  "parksville_qualicum",
];

/*
* Labels come from formatCampus so this sheet and the card's campus line cannot
* disagree. create.tsx keeps its own list, because that one must NOT carry the
* "all" entry -- a listing is posted to exactly one campus.
*/
const CAMPUS_OPTIONS: readonly SelectOption<CampusFilter>[] = [
  { value: "all", label: "All campuses" },
  ...CAMPUSES.map((campus) => ({ value: campus, label: formatCampus(campus) })),
];

/*
* Every ordering, in one list.
*
* Recency and price were two rows until the slider arrived. Two things called
* "Price" -- one ordering the feed, one narrowing it -- read as a leftover, so
* the orderings collapsed into this single row and the slider owns the word.
*/
const SORT_OPTIONS: readonly SelectOption<FeedSort>[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "price_high", label: "Highest price" },
  { value: "price_low", label: "Lowest price" },
];

/** The rows of the overview, in the order they are shown. */
const ROWS: readonly { panel: Exclude<Panel, "root">; label: string }[] = [
  { panel: "campus", label: "Campus" },
  { panel: "category", label: "Category" },
  { panel: "sort", label: "Sort" },
];

/** What {@link FilterSheet} needs from the Discover screen. */
export interface FilterSheetProps {
  campus: CampusFilter;
  onCampusChange: (next: CampusFilter) => void;

  /** `null` is every category. The column is `not null`, so there is no third case. */
  categoryId: string | null;

  /** Top-level categories only. Fetched by the screen — a component that reads
   *  `lib/queries` is a screen wearing the wrong hat. */
  categoryOptions: readonly SelectOption<string>[];
  isLoadingCategories: boolean;

  /** Shown in the category panel when the list is empty. Doubles as the error
   *  channel, the way `Select`'s `emptyMessage` already does. */
  categoriesEmptyMessage: string;

  onCategoryChange: (next: string | null) => void;

  /** One slot. Price and recency both write it, which is what makes them exclusive. */
  sort: FeedSort;
  onSortChange: (next: FeedSort) => void;

  /**
   * The slider's ceiling in whole dollars — the dearest thing listed — or
   * `null` until it is known. `0` means nothing is listed, and no slider is
   * offered rather than a handle with nowhere to go.
   */
  priceCeiling: number | null;

  /** The chosen cap in whole dollars. `0` is free only; `null` is no cap. */
  maxPrice: number | null;
  onMaxPriceChange: (next: number | null) => void;

  /** Put every control back to its default. */
  onReset: () => void;
}

/*
* Def: FilterSheet
* Desc: A 44pt funnel button and the two-level sheet it opens. The overview
* lists the four rows with their current values; tapping one swaps the sheet's
* body for that row's choices and choosing returns to the overview, so campus
* and a sort can be set in one visit.
* Return: the trigger, plus a bottom sheet while it is open.
*/
export function FilterSheet({
  campus,
  onCampusChange,
  categoryId,
  categoryOptions,
  isLoadingCategories,
  categoriesEmptyMessage,
  onCategoryChange,
  sort,
  onSortChange,
  priceCeiling,
  maxPrice,
  onMaxPriceChange,
  onReset,
}: FilterSheetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>("root");
  const insets = useSafeAreaInsets();

  // Drives the filled funnel and whether Reset is offered. Every control
  // compared against its own default, not just campus -- a feed narrowed by
  // category with an outline funnel would say "no filters" while hiding most
  // of it.
  const isFiltered =
    campus !== "all" || categoryId !== null || sort !== "newest" || maxPrice !== null;

  // `0` is free only, so the label cannot be a falsiness check. formatPrice
  // turns 0 into "Free" and is the one place that decision lives.
  // The slider's own value while dragging. The feed refetches on every
  // committed change, so a drag commits once it settles (as SearchField does
  // for typing) rather than once per dollar -- about 450 requests for a drag
  // from $500 to $50. `undefined` = no drag in flight; follow the prop.
  const [draftPrice, setDraftPrice] = useState<number | null | undefined>(undefined);
  const priceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (priceTimer.current !== null) clearTimeout(priceTimer.current);
    },
    [],
  );

  /*
  * Def: handlePriceDrag
  * Desc: Shows the new value at once and commits it 250 ms after the last
  * movement. The top of the scale is "no cap", not a cap of the dearest item.
  * Return: nothing.
  */
  function handlePriceDrag(next: number) {
    const value = priceCeiling !== null && next >= priceCeiling ? null : Math.round(next);
    setDraftPrice(value);

    if (priceTimer.current !== null) clearTimeout(priceTimer.current);
    priceTimer.current = setTimeout(() => {
      priceTimer.current = null;
      onMaxPriceChange(value);
      setDraftPrice(undefined);
    }, PRICE_DEBOUNCE_MS);
  }

  /*
  * Def: handleReset
  * Desc: Drops a drag still waiting to commit, so it can't land on top of the
  * reset a moment later.
  * Return: nothing.
  */
  function handleReset() {
    if (priceTimer.current !== null) clearTimeout(priceTimer.current);
    priceTimer.current = null;
    setDraftPrice(undefined);
    onReset();
  }

  const shownPrice = draftPrice === undefined ? maxPrice : draftPrice;
  const priceLabel = shownPrice === null ? "Any price" : formatPrice(shownPrice * 100);

  const hasSlider = priceCeiling !== null && priceCeiling > 0;

  const chosenCategory = categoryOptions.find((option) => option.value === categoryId);

  /*
  * Def: valueOf
  * Desc: The current setting of one row, for the overview's right column and
  * for its screen-reader label.
  * Return: a short sentence naming what that row is currently set to.
  */
  function valueOf(which: Exclude<Panel, "root">): string {
    if (which === "campus") {
      return campus === "all" ? "All campuses" : formatCampus(campus);
    }

    if (which === "category") {
      if (categoryId === null) return "All categories";
      return chosenCategory?.label ?? "All categories";
    }

    return SORT_OPTIONS.find((option) => option.value === sort)?.label ?? "Newest first";
  }

  /*
  * Def: close
  * Desc: Dismiss, and put the sheet back on the overview. Resetting the panel
  * matters: without it, reopening lands on whichever leaf was last visited,
  * which reads as the sheet having forgotten where it is.
  * Return: nothing.
  */
  function close() {
    setIsOpen(false);
    setPanel("root");
  }

  const title = panel === "root" ? "Filter" : ROWS.find((row) => row.panel === panel)!.label;

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setIsOpen(true)}
        accessibilityRole="button"
        // The visible glyph names nothing on its own, and the state is what a
        // reader needs: whether the feed in front of them is narrowed.
        accessibilityLabel={isFiltered ? "Filters, active" : "Filters"}
        accessibilityState={{ expanded: isOpen }}
        style={styles.iconPill}
      >
        {/* The sliders glyph. Outline to filled is how the tab bar signals
            selection, and it is what keeps "a filter is on" from being colour
            alone. */}
        <Ionicons
          name={isFiltered ? "options" : "options-outline"}
          size={20}
          color={styles.chevron.color}
        />
      </Pressable>

      <Modal
        visible={isOpen}
        transparent
        animationType="slide"
        // Android hardware back closes the sheet, not the screen.
        onRequestClose={close}
      >
        {/* The backdrop is the dismiss target. A sheet whose only way out is a
            button is a trap on a phone. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close filters"
          onPress={close}
          style={styles.backdrop}
        />

        <View style={[styles.sheet, { paddingBottom: insets.bottom + 8 }]}>
          <View style={styles.header}>
            {panel === "root" ? null : (
              <Pressable
                onPress={() => setPanel("root")}
                accessibilityRole="button"
                accessibilityLabel="Back to filters"
                style={styles.headerButton}
              >
                <Ionicons name="chevron-back" size={24} color={styles.backIcon.color} />
              </Pressable>
            )}

            <Text style={styles.sheetTitle}>{title}</Text>

            {panel === "root" && isFiltered ? (
              <Pressable
                onPress={handleReset}
                accessibilityRole="button"
                accessibilityLabel="Reset all filters"
                style={styles.headerButton}
              >
                <Text style={styles.reset}>Reset</Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel="Close filters"
              style={styles.headerButton}
            >
              <Ionicons name="close" size={24} color={styles.headerIcon.color} />
            </Pressable>
          </View>

          <ScrollView
            // Bounded, or eleven categories push the sheet past the top of the
            // screen on a small phone.
            style={styles.sheetList}
            contentContainerStyle={styles.sheetListContent}
          >
            {panel === "root" ? (
              ROWS.map((row) => (
                <Pressable
                  key={row.panel}
                  onPress={() => setPanel(row.panel)}
                  accessibilityRole="button"
                  // The value is the information; the label alone would
                  // announce "Campus, button" and never say of what.
                  accessibilityLabel={row.label + ": " + valueOf(row.panel)}
                  style={styles.row}
                >
                  <Text style={styles.rowLabel}>{row.label}</Text>

                  <Text numberOfLines={1} style={styles.rowValue}>
                    {valueOf(row.panel)}
                  </Text>

                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={styles.chevron.color}
                  />
                </Pressable>
              ))
            ) : (
              <View accessibilityRole="radiogroup" accessibilityLabel={title}>
                {panel === "campus"
                  ? CAMPUS_OPTIONS.map((option) => (
                      <ChoiceRow
                        key={option.value}
                        label={option.label}
                        isChosen={option.value === campus}
                        onPress={() => {
                          onCampusChange(option.value);
                          setPanel("root");
                        }}
                      />
                    ))
                  : null}

                {panel === "category" ? (
                  <>
                    <ChoiceRow
                      label="All categories"
                      isChosen={categoryId === null}
                      onPress={() => {
                        onCategoryChange(null);
                        setPanel("root");
                      }}
                    />

                    {isLoadingCategories ? (
                      <View style={styles.message}>
                        <ActivityIndicator size="small" color={styles.chevron.color} />
                      </View>
                    ) : null}

                    {!isLoadingCategories && categoryOptions.length === 0 ? (
                      <View style={styles.message}>
                        <Text style={styles.messageText}>{categoriesEmptyMessage}</Text>
                      </View>
                    ) : null}

                    {categoryOptions.map((option) => (
                      <ChoiceRow
                        key={option.value}
                        label={option.label}
                        isChosen={option.value === categoryId}
                        onPress={() => {
                          onCategoryChange(option.value);
                          setPanel("root");
                        }}
                      />
                    ))}
                  </>
                ) : null}

                {panel === "sort"
                  ? SORT_OPTIONS.map((option) => (
                      <ChoiceRow
                        key={option.value}
                        label={option.label}
                        isChosen={option.value === sort}
                        onPress={() => {
                          onSortChange(option.value);
                          setPanel("root");
                        }}
                      />
                    ))
                  : null}
              </View>
            )}
          </ScrollView>

          {/* Outside the ScrollView, so it stays put while the rows scroll --
              and only on the overview, where it reads as a fifth control
              rather than something belonging to whichever leaf is open. */}
          {panel === "root" && hasSlider ? (
            <View style={styles.slider}>
              <View style={styles.sliderHead}>
                <Text style={styles.sliderLabel}>Max price</Text>
                <Text style={styles.sliderValue}>{priceLabel}</Text>
              </View>

              {/* On web Host is a plain View; seedColor is what themes the
                  track and thumb to the brand on every platform. */}
              <Host
                matchContents={{ vertical: true }}
                seedColor={BRAND}
                accessibilityLabel={"Max price: " + priceLabel}
                style={styles.sliderHost}
              >
                <Slider
                  min={0}
                  max={priceCeiling}
                  // Whole dollars. Cents would offer $212.37 as a browsing
                  // ceiling, which nobody is looking for.
                  step={1}
                  value={shownPrice ?? priceCeiling}
                  onValueChange={handlePriceDrag}
                />
              </Host>

              <View style={styles.sliderScale}>
                <Text style={styles.sliderBound}>Free</Text>
                <Text style={styles.sliderBound}>{formatPrice(priceCeiling * 100)}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

/** Props for the private {@link ChoiceRow}. */
interface ChoiceRowProps {
  label: string;
  isChosen: boolean;
  onPress: () => void;
}

/*
* Def: ChoiceRow
* Desc: One selectable row in a leaf panel. Private -- it has no meaning
* outside this sheet.
* Return: a pressable row, with a checkmark when it is the chosen one.
*/
function ChoiceRow({ label, isChosen, onPress }: ChoiceRowProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: isChosen }}
      style={styles.row}
    >
      <Text style={[styles.rowLabel, isChosen ? styles.rowLabelChosen : null]}>
        {label}
      </Text>

      {/* The chosen row is marked by a glyph, not by colour alone. */}
      {isChosen ? (
        <Ionicons name="checkmark" size={20} color={styles.rowLabelChosen.color} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Not full width: that would stretch the 44pt button across the whole row
  // and leave nothing for the search field beside it.
  wrap: {
    alignSelf: "flex-start",
  },
  iconPill: {
    alignItems: "center",
    justifyContent: "center",
    // The same 44, radius and fill as the `Field` beside it, so the filter and
    // the search read as one row rather than two controls that met by accident.
    width: 44,
    height: 44,
    borderRadius: 999,
    backgroundColor: SURFACE_SUNKEN,
  },
  chevron: {
    // Read by the `Ionicons` and `ActivityIndicator` `color` props, not applied
    // as a style -- one home for the value either way.
    color: TEXT_TERTIARY,
  },
  backdrop: {
    flex: 1,
    // Black at 40%. The page stays visible behind the sheet, which is what says
    // "on top of the feed" rather than "a new screen".
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  sheet: {
    paddingTop: 8,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: SURFACE,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  headerButton: {
    alignItems: "center",
    justifyContent: "center",
    // The accessibility floor, not a preference. A 24pt glyph pads up to it.
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 8,
  },
  headerIcon: {
    // Read by the `Ionicons` `color` prop.
    color: TEXT_PRIMARY,
  },
  backIcon: {
    // Brand, selected -- the same blue as a selected tab, on every back button.
    color: "#023b8b",
  },
  sheetTitle: {
    // Takes the slack, so Reset and the close glyph sit hard right whether or
    // not the back chevron is present.
    flex: 1,
    paddingHorizontal: 12,
    fontSize: 20,
    lineHeight: 26,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_600SemiBold",
    letterSpacing: -0.2,
    color: TEXT_PRIMARY,
  },
  reset: {
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_500Medium",
    color: BRAND,
  },
  sheetList: {
    // Half a screen at most. `maxHeight` on the ScrollView rather than the
    // sheet, so the header stays put while the list scrolls under it.
    maxHeight: 360,
  },
  sheetListContent: {
    paddingHorizontal: 24,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
  },
  rowLabel: {
    // Takes the slack in both panels: it pushes the overview's value and
    // chevron right, and a leaf panel's checkmark right.
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_PRIMARY,
  },
  rowLabelChosen: {
    fontFamily: "Figtree_600SemiBold",
    // Also read back by the checkmark `color` prop.
    color: BRAND_SELECTED,
  },
  rowValue: {
    // Not flexed: the label already took the slack, so this sits against the
    // chevron and shrinks only when the label cannot give way.
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 20,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  slider: {
    paddingHorizontal: 24,
    paddingTop: 16,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: HAIRLINE,
  },
  sliderHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  sliderLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_PRIMARY,
  },
  sliderValue: {
    // The readout is the point of the control, so it carries the weight a
    // chosen row does rather than sitting back like a hint.
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_600SemiBold",
    color: BRAND_SELECTED,
  },
  sliderHost: {
    width: "100%",
  },
  sliderScale: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  sliderBound: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  message: {
    alignItems: "center",
    paddingVertical: 16,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
});
