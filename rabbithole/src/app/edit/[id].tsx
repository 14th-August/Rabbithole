/*
 * Date: 2026-11-17
 * Edit -- /edit/[id]. Changes a listing's own fields; a root-level route,
 * sibling of conversation/[id].tsx, for the same reason: a focused task
 * screen with no tab bar reason to show. Photos are not editable here --
 * create.tsx has no control for replacing or reordering them either, so
 * this form has nothing to differ from it on that point.
 * Opened from Uploads' own ListingDetailSheet, via its Edit button.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { ChipPicker, ChipToggles, type ChipOption } from "@/components/Chips";
import { Field } from "@/components/Field";
import { FieldError } from "@/components/FieldError";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Select, type SelectOption } from "@/components/Select";
import { TagInput } from "@/components/TagInput";
import { useAsync, type AsyncResult } from "@/lib/hooks";
import { getCategories } from "@/lib/queries/categories";
import { getListingDetail, updateListing } from "@/lib/queries/listings";
import { supabase } from "@/lib/supabase";
import {
  clampPriceInput,
  parsePriceToCents,
  validateListing,
  type ListingProblem,
} from "@/lib/utils";
import type { Campus, Category, ListingCondition, ListingDetail, PaymentMethod } from "@/types";


/** Tertiary text. The label above each control, and the currency symbol. */
const TEXT_TERTIARY = "#6B7688";

/** Secondary text. The loading/not-found state's sentence. */
const TEXT_SECONDARY = "#4C5566";

/** Primary text. The bell and profile glyphs. */
const TEXT_PRIMARY = "#12161D";

/*
* Same four options create.tsx declares -- kept here rather than shared,
* matching that file's own reasoning: Discover's copy needs an "All
* campuses" entry neither form may carry.
*/
const CAMPUS_OPTIONS: readonly SelectOption<Campus>[] = [
  { value: "nanaimo", label: "Nanaimo" },
  { value: "cowichan", label: "Cowichan" },
  { value: "powell_river", label: "Powell River" },
  { value: "parksville_qualicum", label: "Parksville" },
];

const CONDITION_OPTIONS: readonly ChipOption<ListingCondition>[] = [
  { value: "new", label: "New" },
  { value: "like_new", label: "Like new" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "poor", label: "Poor" },
];

const PAYMENT_OPTIONS: readonly ChipOption<PaymentMethod>[] = [
  { value: "cash", label: "Cash" },
  { value: "etransfer", label: "e-Transfer" },
];

/** Same as create.tsx's own -- children filtered out for the same reason. */
function toCategoryOptions(rows: readonly Category[]): SelectOption<string>[] {
  return rows
    .filter((row) => row.parent_category_id === null)
    .map((row) => ({ value: row.id, label: row.name }));
}

/*
* Def: Edit
* Desc: Fetches the listing once via getListingDetail, which is also where
* photoCount for validation comes from -- images themselves are not
* editable here, but a listing already published always has at least one,
* so passing that count through lets validateListing pass without asking
* this form to manage photos it never shows.
* Return: the edit form, or the listing's loading/not-found state.
*/
export default function Edit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [listing, setListing] = useState<AsyncResult<ListingDetail> | null>(null);

  const [title, setTitle] = useState("");
  const [condition, setCondition] = useState<ListingCondition | null>(null);
  const [price, setPrice] = useState("");
  const [payments, setPayments] = useState<PaymentMethod[]>(["cash"]);
  const [description, setDescription] = useState("");
  const [campus, setCampus] = useState<Campus | null>(null);
  const [pickupHint, setPickupHint] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [problem, setProblem] = useState<ListingProblem | null>(null);

  const [categories, setCategories] = useState<AsyncResult<Category[]> | null>(null);

  const submit = useAsync(updateListing);

  useEffect(() => {
    let active = true;

    getListingDetail(supabase, id).then((result) => {
      if (!active) return;

      setListing(result);

      if (result.data !== null) {
        const detail = result.data;
        setTitle(detail.title);
        setCondition(detail.condition);
        setPrice((detail.price_cents / 100).toFixed(2));
        setPayments(
          [
            detail.accepts_cash ? "cash" : null,
            detail.accepts_etransfer ? "etransfer" : null,
          ].filter((method): method is PaymentMethod => method !== null),
        );
        setDescription(detail.description);
        setCampus(detail.campus);
        setPickupHint(detail.pickup_hint ?? "");
        setCategoryId(detail.category.id);
        setTags(detail.tags.map((tag) => tag.name));
      }
    });

    getCategories(supabase).then((result) => {
      if (active) setCategories(result);
    });

    return () => {
      active = false;
    };
  }, [id]);

  const priceMaxLength = /\.\d{2}$/.test(price) ? price.length : undefined;
  const isLoadingCategories = categories === null;
  const categoryOptions = toCategoryOptions(categories?.data ?? []);

  /*
  * Def: handleSubmit
  * Desc: Validates exactly like create.tsx, but with the listing's own
  * current photo count standing in for a well a form with no PhotoPicker
  * never populates.
  * Return: nothing; navigates back on success, sets problem on failure.
  */
  async function handleSubmit() {
    if (listing?.data == null) return;

    const found = validateListing({
      // A draft may genuinely have zero photos -- this screen has no photo
      // control to fix that, and the check exists to gate publishing, not to
      // block editing a draft's other fields.
      photoCount: Math.max(listing.data.images.length, 1),
      title,
      condition,
      price,
      acceptsCash: payments.includes("cash"),
      acceptsEtransfer: payments.includes("etransfer"),
      description,
      campus,
      pickupHint,
      categoryId,
    });

    setProblem(found);
    if (found !== null) return;

    const priceCents = parsePriceToCents(price);

    if (condition === null || campus === null || categoryId === null || priceCents === null) {
      return;
    }

    const trimmedHint = pickupHint.trim();

    const updated = await submit.run(
      supabase,
      listing.data.id,
      {
        title: title.trim(),
        description: description.trim(),
        price_cents: priceCents,
        condition,
        campus,
        pickup_hint: trimmedHint === "" ? null : trimmedHint,
        accepts_cash: payments.includes("cash"),
        accepts_etransfer: payments.includes("etransfer"),
        category_id: categoryId,
      },
      tags,
    );

    if (updated === null) return;

    Alert.alert("Saved", "Your changes are live.");
    // Not back(): always lands on Uploads, the only screen that ever opens
    // this one, rather than trusting whatever's under it in history.
    router.replace("/uploads");
  }

  if (listing === null) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Edit Listing" onBack={() => router.replace("/uploads")} />
        <HeaderGlyphs />
        <View style={styles.state}>
          <Text style={styles.stateText}>Loading…</Text>
        </View>
      </View>
    );
  }

  if (listing.data === null) {
    return (
      <View style={styles.screen}>
        <ScreenHeader title="Edit Listing" onBack={() => router.replace("/uploads")} />
        <HeaderGlyphs />
        <View style={styles.state}>
          <FieldError message={listing.error ?? "We couldn't find that listing."} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Edit Listing" onBack={() => router.replace("/uploads")} />
      <HeaderGlyphs />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
        overScrollMode="never"
      >
        <View style={styles.group}>
          <Text style={styles.groupLabel}>Title</Text>
          <Field
            placeholder="What are you selling?"
            value={title}
            onChangeText={setTitle}
            maxLength={200}
            error={problem?.field === "title" ? problem.message : null}
          />
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Condition</Text>
          <ChipPicker
            options={CONDITION_OPTIONS}
            value={condition}
            onChange={setCondition}
            accessibilityLabel="Condition"
            scrollable
            disabled={submit.isPending}
          />
          {problem?.field === "condition" ? <FieldError message={problem.message} /> : null}
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Price</Text>
          <Field
            placeholder="0.00"
            value={price}
            onChangeText={(next) => setPrice(clampPriceInput(next))}
            keyboardType="decimal-pad"
            maxLength={priceMaxLength}
            leading={<Text style={styles.currency}>$</Text>}
            error={problem?.field === "price" ? problem.message : null}
          />
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Payment type</Text>
          <ChipToggles
            options={PAYMENT_OPTIONS}
            values={payments}
            onChange={setPayments}
            accessibilityLabel="Payment type"
            disabled={submit.isPending}
          />
          {problem?.field === "payment" ? <FieldError message={problem.message} /> : null}
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Description</Text>
          <Field
            placeholder="Condition details, what's included, why you're selling it"
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={4000}
            style={styles.description}
            error={problem?.field === "description" ? problem.message : null}
          />
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Campus</Text>
          <Select
            options={CAMPUS_OPTIONS}
            value={campus}
            onChange={setCampus}
            placeholder="Where will you hand it over?"
            label="Campus"
            disabled={submit.isPending}
          />
          {problem?.field === "campus" ? <FieldError message={problem.message} /> : null}
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Meetup details (optional)</Text>
          <Field
            placeholder="Example: By the bus stop"
            value={pickupHint}
            onChangeText={setPickupHint}
            multiline
            maxLength={200}
            style={styles.meetup}
            error={problem?.field === "pickupHint" ? problem.message : null}
          />
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Category</Text>
          <Select
            options={categoryOptions}
            value={categoryId}
            onChange={setCategoryId}
            placeholder="What kind of thing is it?"
            label="Category"
            isLoading={isLoadingCategories}
            emptyMessage={categories?.error ?? "No categories available"}
            disabled={submit.isPending}
          />
          {problem?.field === "category" ? <FieldError message={problem.message} /> : null}
        </View>

        <View style={styles.group}>
          <Text style={styles.groupLabel}>Tags (optional)</Text>
          <TagInput tags={tags} onChange={setTags} disabled={submit.isPending} />
        </View>

        <Button
          label="Save Changes"
          onPress={() => void handleSubmit()}
          isPending={submit.isPending}
          style={styles.submit}
        />

        {submit.error !== null ? <FieldError message={submit.error} /> : null}
      </ScrollView>
    </View>
  );
}

/** Matches (tabs)/_layout.tsx's own bell/profile hit slops -- neither may
 *  slop inward, since the two boxes sit flush against each other. */
const BELL_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 0 };
const PROFILE_HIT_SLOP = { top: 8, bottom: 8, left: 0, right: 8 };

/*
* Def: HeaderGlyphs
* Desc: The same bell and profile glyphs (tabs)/_layout.tsx floats over every
* tab -- duplicated here rather than reused, since those two read `useOverlay`,
* a context scoped to the tab group this route sits outside of, and this
* screen never has a sheet of its own to step aside for. ScreenHeader already
* reserves the 88pt these need, so the two line up without any coordination.
* Return: the two floating glyphs.
*/
function HeaderGlyphs() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <>
      <Pressable
        onPress={() => Alert.alert("Notifications", "Notifications aren't turned on yet.")}
        accessibilityRole="button"
        accessibilityLabel="Notifications"
        hitSlop={BELL_HIT_SLOP}
        style={[styles.bell, { top: insets.top + 8 }]}
      >
        <Ionicons name="notifications-outline" size={28} color={styles.headerGlyph.color} />
      </Pressable>

      <Pressable
        onPress={() => router.push("/profile")}
        accessibilityRole="button"
        accessibilityLabel="Your profile"
        hitSlop={PROFILE_HIT_SLOP}
        style={[styles.profile, { top: insets.top + 8 }]}
      >
        <Ionicons name="person-circle-outline" size={28} color={styles.headerGlyph.color} />
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Transparent: AppBackground's gradient shows through.
  },
  profile: {
    position: "absolute",
    right: 16,
    alignItems: "center",
    justifyContent: "center",
    width: 44,
    height: 44,
  },
  bell: {
    position: "absolute",
    right: 60,
    alignItems: "center",
    justifyContent: "center",
    width: 44,
    height: 44,
  },
  headerGlyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: TEXT_PRIMARY,
  },
  state: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  stateText: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  content: {
    paddingTop: 8,
    paddingHorizontal: 24,
    gap: 24,
  },
  group: {
    width: "100%",
    gap: 8,
  },
  groupLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  currency: {
    fontSize: 16,
    fontFamily: "Figtree_400Regular",
    includeFontPadding: false,
    color: TEXT_TERTIARY,
  },
  meetup: {
    minHeight: 64,
    borderRadius: 14,
  },
  description: {
    minHeight: 112,
    borderRadius: 14,
  },
  submit: {
    marginTop: 8,
  },
});
