/*
 * Date: 2026-12-10
 * ProfileGlyph: the top-right profile control, showing the signed-in user's own photo.
 * Used by src/app/(tabs)/_layout.tsx and HeaderGlyphs; never on your own profile or its settings screens.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { BUCKETS, publicUrl } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/verification";

/** Brand, selected -- the bell's blue. The fallback glyph. */
const BRAND_SELECTED = "#023b8b";

/** Neither glyph may slop inward: the bell sits flush against this box. */
const PROFILE_HIT_SLOP = { top: 8, bottom: 8, left: 0, right: 8 };

/*
* Def: ProfileGlyph
* Desc: A 44pt button holding your avatar as a 30pt disc, or the person glyph
* when you have no photo or it fails (keyed on the failed URL, so a new photo
* gets a fresh try). Reads the session's profile, so an Edit Profile save
* shows here at once. Opens Edit Profile directly -- its gear holds the
* settings too. `navigate`, not `push`: on /edit-profile it stays put.
* Return: the button; the caller places it through `style`.
*/
export function ProfileGlyph({ style }: { style?: StyleProp<ViewStyle> }) {
  const router = useRouter();
  const { profile } = useSession();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const url = publicUrl(supabase, BUCKETS.avatars, profile?.avatar_path ?? null);
  const showPhoto = url !== null && url !== failedUrl;

  return (
    <Pressable
      onPress={() => router.navigate("/edit-profile")}
      accessibilityRole="button"
      accessibilityLabel="Edit your profile"
      hitSlop={PROFILE_HIT_SLOP}
      style={[styles.button, style]}
    >
      {showPhoto ? (
        <View style={styles.disc}>
          <Image
            source={{ uri: url }}
            style={styles.photo}
            contentFit="cover"
            onError={() => setFailedUrl(url)}
          />
        </View>
      ) : (
        <Ionicons name="person-circle-outline" size={28} color={styles.glyph.color} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  disc: {
    width: 30,
    height: 30,
    borderRadius: 999,
    overflow: "hidden",
    // Input fill, while the photo loads.
    backgroundColor: "#EFF1F5",
  },
  photo: {
    width: "100%",
    height: "100%",
  },
  glyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: BRAND_SELECTED,
  },
});
