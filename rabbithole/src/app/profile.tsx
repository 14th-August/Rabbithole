/*
 * Date: 2026-12-10
 * Profile -- /profile: your own profile, as others see it, with edit and settings.
 * Opened by tapping your own name as a seller; the profile glyph goes to Edit Profile.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import { ListingDetailSheet } from "@/components/ListingDetailSheet";
import { ProfileSettingsSheet } from "@/components/ProfileSettingsSheet";
import { ProfileSkeleton, ProfileView } from "@/components/ProfileView";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useListingDetailOverlay, useProfilePage } from "@/lib/hooks";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { presenceOf } from "@/lib/utils";
import { useSession } from "@/lib/verification";

/** Brand, selected -- the back arrow's blue. The edit and settings icons. */
const BRAND_SELECTED = "#023b8b";

/** Matches ScreenHeader's back button. */
const ICON_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/** The grid gutter Discover uses, so a card here is the same width as there. */
const GRID_INSET = 64;

/*
* Def: Profile
* Desc: Your own profile in the same layout everyone else sees (ProfileView),
* plus a pencil to Edit Profile and a gear for settings. Your listings open
* the same detail sheet as Discover.
* Return: the screen.
*/
export default function Profile() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const page = useProfilePage(supabase, viewerId, true);
  const overlay = useListingDetailOverlay(viewerId);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const cardWidth = (width - GRID_INSET) / 2;

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="Profile"
        // Opened by a link or a web refresh there is nothing to go back to.
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        right={
          <>
            <Pressable
              onPress={() => router.push("/edit-profile")}
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
              hitSlop={ICON_HIT_SLOP}
              style={styles.iconButton}
            >
              <Ionicons name="create-outline" size={24} color={styles.icon.color} />
            </Pressable>
            <Pressable
              onPress={() => setIsSettingsOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={ICON_HIT_SLOP}
              style={styles.iconButton}
            >
              <Ionicons name="settings-outline" size={24} color={styles.icon.color} />
            </Pressable>
          </>
        }
      />

      {page.isLoading ? <ProfileSkeleton /> : null}

      {!page.isLoading && page.error !== null ? (
        <View style={styles.state}>
          <FieldError message="We couldn't load your profile." />
          <Button label="Try again" onPress={page.retry} />
        </View>
      ) : null}

      {page.profile !== null ? (
        <ProfileView
          profile={page.profile}
          avatarUrl={publicUrl(supabase, BUCKETS.avatars, page.profile.avatar_path)}
          presence={presenceOf(page.profile.last_active_at, new Date())}
          availableCount={page.availableCount}
          listings={page.listings}
          cardWidth={cardWidth}
          imageUrlFor={(listing) =>
            publicUrl(supabase, BUCKETS.listingImages, listing.primary_image?.storage_path ?? null)
          }
          onSelectListing={overlay.selectListing}
          isSelf
        />
      ) : null}

      <ListingDetailSheet
        key={overlay.sheetResetKey}
        listingId={overlay.selectedListingId}
        detail={overlay.detail?.data ?? null}
        isLoading={overlay.selectedListingId !== null && overlay.detail === null}
        error={overlay.detail?.error ?? null}
        imageUrls={(overlay.detail?.data?.images ?? [])
          .map((image) => publicUrl(supabase, BUCKETS.listingImages, image.storage_path))
          .filter((url): url is string => url !== null)}
        sellerAvatarUrl={publicUrl(
          supabase,
          BUCKETS.avatars,
          overlay.detail?.data?.seller.avatar_path ?? null,
        )}
        viewerId={viewerId}
        onDismiss={overlay.dismiss}
        onSeeSeller={overlay.handleSeeSeller}
      />

      <ProfileSettingsSheet
        visible={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onChangePassword={() => router.push("/change-password")}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Transparent: the navigator theme paints the page white.
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  icon: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: BRAND_SELECTED,
  },
  state: {
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 24,
    paddingTop: 32,
  },
});
