/*
 * Date: 2026-12-05
 * User profile -- /user/[id]: another student as campus sees them. A prototype.
 * Opened from a conversation's "See profile".
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import { ScreenHeader } from "@/components/ScreenHeader";
import type { AsyncResult } from "@/lib/hooks";
import { getPublicProfile } from "@/lib/queries/profiles";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { formatCampus, formatRating, formatRelativeTime } from "@/lib/utils";
import type { PublicProfile } from "@/types";

/** Primary text. The username, stat values, the bio. */
const TEXT_PRIMARY = "#12161D";
/** Secondary text. Campus, member-since, the unavailable copy. */
const TEXT_SECONDARY = "#4C5566";
/** Tertiary text. Stat labels. */
const TEXT_TERTIARY = "#6B7688";
/** Brand. The verified badge's glyph and label. */
const BRAND = "#0165F2";
/** Input fill. The avatar disc and the skeleton blocks. */
const SURFACE_SUNKEN = "#EFF1F5";

/*
* Def: UserProfile
* Desc: Fetches the profile by the route's id. getPublicProfile answers an
* unknown id with null data and no error, which renders as unavailable, the
* same as a suspended, banned or deleted account.
* Return: the profile screen.
*/
export default function UserProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  // Stored with the id it answers, so navigating to another profile reads as
  // loading without clearing state inside the effect.
  const [loaded, setLoaded] = useState<{
    id: string;
    result: AsyncResult<PublicProfile | null>;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    getPublicProfile(supabase, id).then((result) => {
      if (active) setLoaded({ id, result });
    });

    return () => {
      active = false;
    };
  }, [id, reloadKey]);

  /*
  * Def: handleRetry
  * Desc: Back to the skeleton, then a fresh fetch.
  * Return: nothing.
  */
  function handleRetry() {
    setLoaded(null);
    setReloadKey((key) => key + 1);
  }

  const result = loaded !== null && loaded.id === id ? loaded.result : null;
  const profile = result?.data ?? null;
  const isUnavailable =
    result !== null && result.error === null && (profile === null || profile.status !== "active");

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Profile" onBack={() => router.back()} />

      {result === null ? <LoadingState /> : null}

      {result !== null && result.error !== null ? (
        <View style={styles.state}>
          <FieldError message="We couldn't load this profile." />
          <Button label="Try again" onPress={handleRetry} />
        </View>
      ) : null}

      {isUnavailable ? (
        <View style={styles.state}>
          <Text style={styles.unavailable}>This account is no longer available.</Text>
        </View>
      ) : null}

      {profile !== null && !isUnavailable ? <ProfileBody profile={profile} /> : null}
    </View>
  );
}

/*
* Def: ProfileBody
* Desc: Identity, then reputation, then history. Every nullable field either
* has its own wording or does not render: a null rating is "New seller", a
* null response rate or last-active is simply absent, never "0%".
* Return: the scrollable profile.
*/
function ProfileBody({ profile }: { profile: PublicProfile }) {
  const avatarUrl = publicUrl(supabase, BUCKETS.avatars, profile.avatar_path);
  const rating = formatRating(profile.rating_avg, profile.rating_count);
  const memberSince = new Date(profile.created_at).toLocaleDateString("en-CA", {
    month: "long",
    year: "numeric",
  });

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <View style={styles.identity}>
        <View style={styles.avatar}>
          {avatarUrl !== null ? (
            <Image
              source={{ uri: avatarUrl }}
              style={styles.avatarImage}
              contentFit="cover"
              accessibilityLabel={`${profile.username}'s photo`}
            />
          ) : (
            <Text style={styles.avatarInitial}>
              {profile.username.trim().charAt(0).toUpperCase()}
            </Text>
          )}
        </View>

        <Text style={styles.username}>{profile.username}</Text>

        {profile.campus !== null ? (
          <Text style={styles.secondary}>{formatCampus(profile.campus)}</Text>
        ) : null}

        {profile.viu_verified_at !== null ? (
          <View style={styles.badge}>
            <Ionicons name="shield-checkmark" size={14} color={styles.badgeLabel.color} />
            <Text style={styles.badgeLabel}>VIU verified</Text>
          </View>
        ) : null}
      </View>

      {profile.bio !== null && profile.bio.trim().length > 0 ? (
        <Text style={styles.bio}>{profile.bio}</Text>
      ) : null}

      <View style={styles.stats}>
        <Stat
          value={rating.label}
          label={rating.detail ?? "No reviews yet"}
          icon={rating.hasReviews ? "star" : undefined}
        />
        <Stat value={String(profile.completed_sales)} label="Sales" />
        {profile.response_rate !== null ? (
          <Stat value={`${Math.round(profile.response_rate * 100)}%`} label="Response rate" />
        ) : null}
      </View>

      <View style={styles.history}>
        <Text style={styles.secondary}>Member since {memberSince}</Text>
        {profile.last_active_at !== null ? (
          <Text style={styles.secondary}>
            Last active {formatRelativeTime(profile.last_active_at)}
          </Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

/** What {@link Stat} needs to render one figure. */
interface StatProps {
  value: string;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
}

/** One figure over its label, a third of the stats card. */
function Stat({ value, label, icon }: StatProps) {
  return (
    <View style={styles.stat}>
      <View style={styles.statValueRow}>
        {icon !== undefined ? (
          <Ionicons name={icon} size={16} color={styles.statValue.color} />
        ) : null}
        <Text style={styles.statValue}>{value}</Text>
      </View>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

/*
* Def: LoadingState
* Desc: The avatar disc, a name bar and the stats card, on the input fill.
* Return: the skeleton.
*/
function LoadingState() {
  return (
    <View
      style={styles.body}
      accessibilityState={{ busy: true }}
      accessibilityLabel="Loading profile"
    >
      <View style={styles.identity}>
        <View style={styles.avatar} />
        <View style={styles.skeletonName} />
      </View>
      <View style={styles.skeletonStats} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Transparent: the navigator theme paints the page white.
  },
  state: {
    paddingHorizontal: 24,
    paddingTop: 24,
    gap: 12,
  },
  unavailable: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  body: {
    paddingHorizontal: 24,
    paddingBottom: 48,
    gap: 24,
  },
  identity: {
    alignItems: "center",
    gap: 8,
  },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: SURFACE_SUNKEN,
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  avatarInitial: {
    fontSize: 32,
    lineHeight: 40,
    fontFamily: "Figtree_700Bold",
    color: TEXT_PRIMARY,
  },
  username: {
    fontSize: 20,
    lineHeight: 26,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_600SemiBold",
    color: TEXT_PRIMARY,
  },
  secondary: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    color: TEXT_SECONDARY,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: SURFACE_SUNKEN,
  },
  badgeLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: "Figtree_600SemiBold",
    color: BRAND,
  },
  bio: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    color: TEXT_PRIMARY,
  },
  stats: {
    flexDirection: "row",
    paddingVertical: 16,
    borderRadius: 14,
    // Card white -- the stats sit on a card against the page grey.
    backgroundColor: "#FFFFFF",
  },
  stat: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
  },
  statValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  statValue: {
    fontSize: 17,
    lineHeight: 22,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_PRIMARY,
  },
  statLabel: {
    textAlign: "center",
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    color: TEXT_TERTIARY,
  },
  history: {
    alignItems: "center",
    gap: 4,
  },
  skeletonName: {
    width: 140,
    height: 20,
    borderRadius: 6,
    backgroundColor: SURFACE_SUNKEN,
  },
  skeletonStats: {
    height: 80,
    borderRadius: 14,
    backgroundColor: SURFACE_SUNKEN,
  },
});
