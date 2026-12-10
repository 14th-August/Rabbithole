/*
 * Date: 2026-12-10
 * Edit Profile -- /edit-profile: photo, username, campus and bio.
 * Opened from the profile's pencil.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { FieldError } from "@/components/FieldError";
import { ProfileSettingsSheet } from "@/components/ProfileSettingsSheet";
import { ScreenHeader } from "@/components/ScreenHeader";
import { Select, type SelectOption } from "@/components/Select";
import { normalizeToJpeg } from "@/lib/images";
import { updateMyProfile } from "@/lib/queries/profiles";
import { BUCKETS, publicUrl, removeAvatar, uploadAvatar, type ImageAsset } from "@/lib/queries/storage";
import { supabase } from "@/lib/supabase";
import { useSession, validateUsername } from "@/lib/verification";
import type { Campus, MyProfile } from "@/types";

/** Brand, selected -- the back arrow's blue. The gear, and the camera badge. */
const BRAND_SELECTED = "#023b8b";
/** Tertiary text. The label above each field. */
const TEXT_TERTIARY = "#6B7688";
/** Input fill. The avatar disc. */
const SURFACE_SUNKEN = "#EFF1F5";

/** Matches profiles_bio_check. */
const BIO_MAX = 300;

/** Same four options create.tsx offers. */
const CAMPUS_OPTIONS: readonly SelectOption<Campus>[] = [
  { value: "nanaimo", label: "Nanaimo" },
  { value: "cowichan", label: "Cowichan" },
  { value: "powell_river", label: "Powell River" },
  { value: "parksville_qualicum", label: "Parksville" },
];

/** Which field a problem belongs to, so it renders under that field. */
type Problem = { field: "username" | "bio" | "photo" | "form"; message: string };

/*
* Def: EditProfile
* Desc: The form is seeded once from the session's profile. It waits for the
* profile rather than seeding with blanks a fast tap could save over the real
* values. Edits are local until Save.
* Return: the screen, or a loading line until the profile arrives.
*/
export default function EditProfile() {
  const router = useRouter();
  const { profile } = useSession();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title="Edit Profile"
        // Opened by a link or a web refresh there is nothing to go back to.
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/profile"))}
        right={
          <Pressable
            onPress={() => setIsSettingsOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            hitSlop={8}
            style={styles.iconButton}
          >
            <Ionicons name="settings-outline" size={24} color={styles.brandGlyph.color} />
          </Pressable>
        }
      />

      {profile === null ? (
        <Text style={styles.loading} accessibilityState={{ busy: true }}>
          Loading…
        </Text>
      ) : (
        // Keyed on the id, so a different account never inherits typed values.
        <EditForm key={profile.id} profile={profile} />
      )}

      <ProfileSettingsSheet
        visible={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onChangePassword={() => router.push("/change-password")}
      />
    </View>
  );
}

/*
* Def: EditForm
* Desc: Validates locally, then saves in the order that can't strand
* anything: upload the new photo, save the profile pointing at it, and only
* then delete the old file (or, if the save failed, the new one). The
* password is auth, not the profile row, so it has its own screen.
* Return: the form.
*/
function EditForm({ profile }: { profile: MyProfile }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { refreshProfile } = useSession();

  const [username, setUsername] = useState(profile.username);
  const [campus, setCampus] = useState<Campus | null>(profile.campus);
  const [bio, setBio] = useState(profile.bio ?? "");
  const [photo, setPhoto] = useState<ImageAsset | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  // The stored photo's URL if it failed to load, so the initial shows instead.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const currentAvatarUrl = publicUrl(supabase, BUCKETS.avatars, profile.avatar_path);
  const storedAvatar = currentAvatarUrl !== failedUrl ? currentAvatarUrl : null;
  const shownAvatar = photo?.uri ?? storedAvatar;

  /*
  * Def: pickPhoto
  * Desc: The library, cropped square -- the avatar is a circle. Re-encoded to
  * a JPEG straight away, since the avatars bucket accepts nothing else.
  * Return: nothing; sets the preview or a problem.
  */
  async function pickPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (result.canceled) return;

    const asset = result.assets[0];
    const jpeg = await normalizeToJpeg({ uri: asset.uri, width: asset.width, height: asset.height });
    if (jpeg === null) {
      setProblem({ field: "photo", message: "That photo couldn't be used. Try another." });
      return;
    }
    setProblem(null);
    setPhoto(jpeg);
  }

  /*
  * Def: validate
  * Desc: The same limits the database and auth server enforce, checked first
  * so a mistake costs a keystroke, not a round trip.
  * Return: the first problem, or null.
  */
  function validate(): Problem | null {
    const usernameProblem = validateUsername(username);
    if (usernameProblem !== null) return { field: "username", message: usernameProblem };
    if (bio.length > BIO_MAX) return { field: "bio", message: `Keep your bio under ${BIO_MAX} characters.` };
    return null;
  }

  async function handleSave() {
    const found = validate();
    setProblem(found);
    if (found !== null) return;

    setIsSaving(true);
    try {
      let newAvatarPath: string | null = null;
      if (photo !== null) {
        const uploaded = await uploadAvatar(supabase, profile.id, photo);
        if (uploaded.error !== null) {
          setProblem({ field: "photo", message: uploaded.error });
          return;
        }
        newAvatarPath = uploaded.data;
      }

      const trimmedBio = bio.trim();
      const saved = await updateMyProfile(supabase, profile.id, {
        username: username.trim(),
        campus,
        bio: trimmedBio === "" ? null : trimmedBio,
        ...(newAvatarPath !== null ? { avatar_path: newAvatarPath } : {}),
      });

      if (saved.error !== null) {
        // The new file is orphaned now; the old one is still in use.
        await removeAvatar(supabase, profile.id, newAvatarPath);
        setProblem({ field: "form", message: saved.error });
        return;
      }

      if (newAvatarPath !== null) await removeAvatar(supabase, profile.id, profile.avatar_path);

      refreshProfile();
      if (router.canGoBack()) router.back();
      else router.replace("/profile");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.avatarBlock}>
        <Pressable
          onPress={() => void pickPhoto()}
          disabled={isSaving}
          accessibilityRole="button"
          accessibilityLabel="Change profile photo"
          style={styles.avatar}
        >
          {shownAvatar !== null ? (
            <Image
              source={{ uri: shownAvatar }}
              style={styles.avatarImage}
              contentFit="cover"
              onError={() => {
                if (shownAvatar === currentAvatarUrl) setFailedUrl(currentAvatarUrl);
              }}
            />
          ) : (
            <Text style={styles.avatarInitial}>{username.trim().charAt(0).toUpperCase()}</Text>
          )}
        </Pressable>
        {/* Outside the disc's clip, on its lower right, per the wireframe. */}
        <View style={styles.cameraBadge} pointerEvents="none">
          <Ionicons name="camera" size={16} color={styles.cameraGlyph.color} />
        </View>
        {problem?.field === "photo" ? <FieldError message={problem.message} /> : null}
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>Username</Text>
        <Field
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          maxLength={30}
          accessibilityLabel="Username"
          error={problem?.field === "username" ? problem.message : null}
        />
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>Campus</Text>
        <Select
          options={CAMPUS_OPTIONS}
          value={campus}
          onChange={setCampus}
          placeholder="Your home campus"
          label="Campus"
          disabled={isSaving}
        />
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>Bio</Text>
        <Field
          value={bio}
          onChangeText={setBio}
          placeholder="What you study, what you sell, how to reach you"
          multiline
          maxLength={BIO_MAX}
          accessibilityLabel="Bio"
          style={styles.bio}
          error={problem?.field === "bio" ? problem.message : null}
        />
      </View>

      <Button label="Save Changes" onPress={() => void handleSave()} isPending={isSaving} />
      {problem?.field === "form" ? <FieldError message={problem.message} /> : null}
    </ScrollView>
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
  brandGlyph: {
    // Read by the `Ionicons` `color` prop, not applied as a style.
    color: BRAND_SELECTED,
  },
  loading: {
    paddingHorizontal: 24,
    paddingTop: 32,
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    // Secondary text.
    color: "#4C5566",
  },
  form: {
    paddingHorizontal: 24,
    gap: 16,
  },
  avatarBlock: {
    alignItems: "center",
    gap: 8,
    paddingBottom: 8,
  },
  avatar: {
    width: 104,
    height: 104,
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
    fontSize: 36,
    lineHeight: 42,
    fontFamily: "Figtree_600SemiBold",
    // Secondary text.
    color: "#4C5566",
  },
  cameraBadge: {
    position: "absolute",
    // Sits on the disc's lower-right edge: half the disc, less a little.
    top: 76,
    left: "50%",
    marginLeft: 28,
    width: 32,
    height: 32,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BRAND_SELECTED,
    borderWidth: 2,
    // Card white: the ring that lifts the badge off the photo.
    borderColor: "#FFFFFF",
  },
  cameraGlyph: {
    // On brand. Read by the `Ionicons` `color` prop.
    color: "#FFFFFF",
  },
  group: {
    gap: 8,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_600SemiBold",
    color: TEXT_TERTIARY,
  },
  bio: {
    // The profile's bio box: 14pt corners, not the single-line pill, so the
    // text keeps clear of them.
    minHeight: 104,
    borderRadius: 14,
  },
});
