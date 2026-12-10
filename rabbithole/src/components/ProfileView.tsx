/*
 * Date: 2026-12-10
 * ProfileView: a profile's body -- avatar and presence, name, stats, bio, and items for sale.
 * Used by src/app/profile.tsx (your own) and src/app/user/[id].tsx (anyone's).
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useState } from "react";
import { FlatList, ScrollView, StyleSheet, Text, View } from "react-native";

import { ListingCard } from "@/components/ListingCard";
import { formatCampus, formatRating, type Presence } from "@/lib/utils";
import type { ListingSummary, PublicProfile } from "@/types";

/** Primary text. The username, stat values. */
const TEXT_PRIMARY = "#12161D";
/** Secondary text. The bio, the campus pill, the empty line. */
const TEXT_SECONDARY = "#4C5566";
/** Tertiary text. Stat labels. */
const TEXT_TERTIARY = "#6B7688";
/** Input fill. The avatar disc, the campus pill, the bio box, skeleton blocks. */
const SURFACE_SUNKEN = "#EFF1F5";
/** Card white. The ring that lifts the presence dot off the avatar. */
const SURFACE_CARD = "#FFFFFF";

/** The dot's colour per state, and the words that say the same thing -- so
 *  presence is never carried by colour alone. */
const PRESENCE: Record<Presence, { color: string; label: string }> = {
  active: { color: "#16A34A", label: "Active now" },
  away: { color: "#F59E0B", label: "Active earlier today" },
  offline: { color: "#DC2626", label: "Not active today" },
};

/** What {@link ProfileView} takes. */
export interface ProfileViewProps {
  profile: PublicProfile;
  /** Resolved by the screen; `null` shows the initial. */
  avatarUrl: string | null;
  /** `null` draws no dot: hidden by the user, or never seen. */
  presence: Presence | null;
  availableCount: number;
  listings: readonly ListingSummary[];
  cardWidth: number;
  /** Resolves a card's photo -- the screen holds the client, not this. */
  imageUrlFor: (listing: ListingSummary) => string | null;
  onSelectListing: (listingId: string) => void;
  /** Words the empty states for your own profile rather than someone else's. */
  isSelf: boolean;
}

/*
* Def: ProfileView
* Desc: The Wireframes 2 profile, top to bottom: avatar with presence dot,
* username, campus pill; three stats; the bio; and a sideways row of the same
* ListingCards Discover shows, each opening the same detail sheet through
* the screen's onSelectListing. Purely presentational.
* Return: the scrollable profile body.
*/
export function ProfileView({
  profile,
  avatarUrl,
  presence,
  availableCount,
  listings,
  cardWidth,
  imageUrlFor,
  onSelectListing,
  isSelf,
}: ProfileViewProps) {
  const rating = formatRating(profile.rating_avg, profile.rating_count);
  const bio = profile.bio?.trim() ?? "";

  return (
    <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
      <View style={styles.identity}>
        <Avatar url={avatarUrl} username={profile.username} presence={presence} />

        <Text style={styles.username}>{profile.username}</Text>

        {profile.campus !== null ? (
          <View style={styles.campusPill}>
            <Text style={styles.campusLabel}>{formatCampus(profile.campus)}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.stats}>
        <Stat value={String(availableCount)} label={availableCount === 1 ? "Available Item" : "Available Items"} />
        <Stat value={formatMemberSince(profile.created_at)} label="Member Since" />
        <Stat
          value={rating.label}
          label={rating.detail ?? "Rating"}
          icon={rating.hasReviews ? "star" : undefined}
        />
      </View>

      <View style={styles.bioBox}>
        <Text style={bio === "" ? styles.bioEmpty : styles.bio}>
          {bio === "" ? (isSelf ? "Add a bio from Edit Profile." : "No bio yet.") : bio}
        </Text>
      </View>

      <View style={styles.listingsSection}>
        <Text style={styles.sectionTitle}>Items for sale</Text>

        {listings.length === 0 ? (
          <Text style={styles.empty}>
            {isSelf ? "You have nothing for sale right now." : "Nothing for sale right now."}
          </Text>
        ) : (
          <FlatList
            horizontal
            data={listings}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            // Snap a card at a time: the row is browsed by swiping.
            snapToInterval={cardWidth + 16}
            decelerationRate="fast"
            contentContainerStyle={styles.listingsRow}
            renderItem={({ item }) => (
              <ListingCard
                listing={item}
                imageUrl={imageUrlFor(item)}
                cardWidth={cardWidth}
                showCampus
                onPress={() => onSelectListing(item.id)}
              />
            )}
          />
        )}
      </View>
    </ScrollView>
  );
}

/*
* Def: formatMemberSince
* Desc: The wireframe's YYYY/MM/DD, from the local date the account was made.
* Return: the date string.
*/
function formatMemberSince(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
}

/*
* Def: Avatar
* Desc: The 96pt disc -- the photo, or the initial when there is none or it
* fails to load (keyed on the failed URL, so a new photo gets a fresh try) --
* with the presence dot on its lower right.
* Return: the avatar.
*/
function Avatar({
  url,
  username,
  presence,
}: {
  url: string | null;
  username: string;
  presence: Presence | null;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = url !== null && url !== failedUrl;

  return (
    <View style={styles.avatarWrap}>
      <View style={styles.avatar} accessible={false}>
        {showPhoto ? (
          <Image
            source={{ uri: url }}
            style={styles.avatarImage}
            contentFit="cover"
            onError={() => setFailedUrl(url)}
          />
        ) : (
          <Text style={styles.avatarInitial}>{username.trim().charAt(0).toUpperCase()}</Text>
        )}
      </View>

      {presence !== null ? (
        <View
          style={[styles.presenceDot, { backgroundColor: PRESENCE[presence].color }]}
          accessible
          accessibilityLabel={PRESENCE[presence].label}
        />
      ) : null}
    </View>
  );
}

/** One figure over its label, a third of the stats row. */
function Stat({
  value,
  label,
  icon,
}: {
  value: string;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${label}: ${value}`}>
      <View style={styles.statValueRow}>
        {icon !== undefined ? (
          <Ionicons name={icon} size={15} color={styles.statValue.color} />
        ) : null}
        <Text style={styles.statValue}>{value}</Text>
      </View>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

/*
* Def: ProfileSkeleton
* Desc: The loading state, shaped like the profile: the disc, a name bar, the
* stats row and the bio box, on the input fill.
* Return: the skeleton.
*/
export function ProfileSkeleton() {
  return (
    <View
      style={styles.body}
      accessible
      accessibilityLabel="Loading profile"
      accessibilityState={{ busy: true }}
    >
      <View style={styles.identity}>
        <View style={styles.avatar} />
        <View style={styles.skeletonName} />
      </View>
      <View style={styles.skeletonStats} />
      <View style={styles.skeletonBio} />
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: 24,
    paddingBottom: 48,
    gap: 24,
  },
  identity: {
    alignItems: "center",
    gap: 8,
  },
  avatarWrap: {
    width: 96,
    height: 96,
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 999,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: SURFACE_SUNKEN,
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  avatarInitial: {
    fontSize: 32,
    lineHeight: 38,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_SECONDARY,
  },
  presenceDot: {
    position: "absolute",
    right: 4,
    bottom: 4,
    width: 20,
    height: 20,
    borderRadius: 999,
    borderWidth: 3,
    borderColor: SURFACE_CARD,
  },
  username: {
    fontSize: 20,
    lineHeight: 26,
    // A section-level heading: the VIU logo's serif.
    fontFamily: "BodoniModa_600SemiBold",
    color: TEXT_PRIMARY,
  },
  campusPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: SURFACE_SUNKEN,
  },
  campusLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_500Medium",
    color: TEXT_SECONDARY,
  },
  stats: {
    flexDirection: "row",
  },
  stat: {
    flex: 1,
    alignItems: "center",
    gap: 2,
  },
  statValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  statValue: {
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Figtree_700Bold",
    color: TEXT_PRIMARY,
  },
  statLabel: {
    textAlign: "center",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  bioBox: {
    minHeight: 88,
    padding: 16,
    borderRadius: 14,
    backgroundColor: SURFACE_SUNKEN,
    justifyContent: "center",
  },
  bio: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  bioEmpty: {
    textAlign: "center",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  listingsSection: {
    gap: 12,
  },
  sectionTitle: {
    textAlign: "center",
    fontSize: 20,
    lineHeight: 26,
    fontFamily: "BodoniModa_600SemiBold",
    color: TEXT_PRIMARY,
  },
  listingsRow: {
    gap: 16,
    // Centres a row too short to scroll under the centred title; a longer one
    // overflows, which leaves the grow nothing to centre and scrolls as before.
    flexGrow: 1,
    justifyContent: "center",
  },
  empty: {
    textAlign: "center",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  skeletonName: {
    width: 140,
    height: 22,
    borderRadius: 6,
    backgroundColor: SURFACE_SUNKEN,
  },
  skeletonStats: {
    height: 48,
    borderRadius: 14,
    backgroundColor: SURFACE_SUNKEN,
  },
  skeletonBio: {
    height: 88,
    borderRadius: 14,
    backgroundColor: SURFACE_SUNKEN,
  },
});
