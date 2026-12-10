/*
 * Date: 2026-12-10
 * User profile -- /user/[id]: another student as campus sees them.
 * Opened from a listing's seller row and a conversation's "See profile".
*/

import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { Button } from "@/components/Button";
import { FieldError } from "@/components/FieldError";
import { HeaderGlyphs } from "@/components/HeaderGlyphs";
import { ListingDetailSheet } from "@/components/ListingDetailSheet";
import { ProfileSkeleton, ProfileView } from "@/components/ProfileView";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useListingDetailOverlay, useProfilePage } from "@/lib/hooks";
import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { presenceOf } from "@/lib/utils";
import { useSession } from "@/lib/verification";

/** The grid gutter Discover uses, so a card here is the same width as there. */
const GRID_INSET = 64;

/*
* Def: UserProfile
* Desc: Loads the profile, its active-listing count and its listings
* together, and renders them through ProfileView. An unknown id, or an
* account that is suspended, banned or deleted, reads as unavailable. Their
* listings open the same detail sheet as Discover, Message Seller included.
* Return: the profile screen.
*/
export default function UserProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { session } = useSession();
  const viewerId = session?.user.id ?? null;

  const page = useProfilePage(supabase, id, false);
  const overlay = useListingDetailOverlay(viewerId);

  const cardWidth = (width - GRID_INSET) / 2;

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="Profile"
        // Opened by a link or a web refresh there is nothing to go back to.
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
      <HeaderGlyphs />

      {page.isLoading ? <ProfileSkeleton /> : null}

      {!page.isLoading && page.error !== null ? (
        <View style={styles.state}>
          <FieldError message="We couldn't load this profile." />
          <Button label="Try again" onPress={page.retry} />
        </View>
      ) : null}

      {page.isUnavailable ? (
        <View style={styles.state}>
          <Text style={styles.unavailable}>This account is no longer available.</Text>
        </View>
      ) : null}

      {page.profile !== null && !page.isUnavailable ? (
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
          isSelf={false}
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
        onMessageSeller={overlay.handleMessageSeller}
        isSendingMessage={overlay.isSendingMessage}
        messageError={overlay.messageError}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Transparent: the navigator theme paints the page white.
  },
  state: {
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 24,
    paddingTop: 32,
  },
  unavailable: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    // Secondary text.
    color: "#4C5566",
  },
});
