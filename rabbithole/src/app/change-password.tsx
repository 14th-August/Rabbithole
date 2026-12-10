/*
 * Date: 2026-12-10
 * Change Password -- /change-password: current password, then the new one twice.
 * Opened from the profile settings sheet's "Change password".
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { FieldError } from "@/components/FieldError";
import { ScreenHeader } from "@/components/ScreenHeader";
import { supabase } from "@/lib/supabase";
import { changePassword, useSession } from "@/lib/verification";

/** Tertiary text. The label above each field. */
const TEXT_TERTIARY = "#6B7688";

/** Matches GoTrue's minimum_password_length in supabase/config.toml. */
const PASSWORD_MIN = 6;

/** Grows the 20pt eye glyph to the 44pt tap floor. */
const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

/** Which field a problem belongs to, so it renders under that field. */
type Problem = { field: "current" | "next" | "confirm" | "form"; message: string };

/*
* Def: ChangePassword
* Desc: Validates locally (length, match, actually different), then
* changePassword checks the current password before setting the new one.
* One eye toggle reveals all three, as on sign-up. Success says so in place
* rather than leaving silently, then offers the way back.
* Return: the screen.
*/
export default function ChangePassword() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const email = session?.user.email ?? null;

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [isVisible, setIsVisible] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDone, setIsDone] = useState(false);

  function goBack() {
    // Opened by a link or a web refresh there is nothing to go back to.
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }

  /*
  * Def: validate
  * Desc: The checks that need no round trip, in the order the fields appear.
  * Return: the first problem, or null.
  */
  function validate(): Problem | null {
    if (current === "") return { field: "current", message: "Enter your current password." };
    if (next.length < PASSWORD_MIN) {
      return { field: "next", message: `Passwords are at least ${PASSWORD_MIN} characters.` };
    }
    if (next === current) return { field: "next", message: "Pick a password you aren't using now." };
    if (confirm !== next) return { field: "confirm", message: "Those passwords don't match." };
    return null;
  }

  async function handleSave() {
    const found = validate();
    setProblem(found);
    if (found !== null || email === null) return;

    setIsSaving(true);
    const result = await changePassword(supabase, {
      email,
      currentPassword: current,
      newPassword: next,
    });
    setIsSaving(false);

    if (result.error !== null) {
      const isCurrent = result.error === "Your current password isn't right.";
      setProblem({ field: isCurrent ? "current" : "form", message: result.error });
      return;
    }

    setCurrent("");
    setNext("");
    setConfirm("");
    setIsDone(true);
  }

  const eye = (
    <Pressable
      onPress={() => setIsVisible(!isVisible)}
      accessibilityRole="button"
      accessibilityLabel={isVisible ? "Hide passwords" : "Show passwords"}
      hitSlop={HIT_SLOP}
    >
      <Ionicons
        name={isVisible ? "eye-off-outline" : "eye-outline"}
        size={20}
        color={styles.eyeIcon.color}
      />
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Change Password" onBack={goBack} // No glyphs: a step inside settings, like Edit Profile.
        right={null} />

      <ScrollView
        contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        {isDone ? (
          <View style={styles.done} accessibilityRole="alert">
            <Text style={styles.doneText}>Your password has been changed.</Text>
            <Button label="Done" onPress={goBack} />
          </View>
        ) : (
          <>
            <View style={styles.group}>
              <Text style={styles.label}>Current password</Text>
              <Field
                value={current}
                onChangeText={setCurrent}
                editable={!isSaving}
                secureTextEntry={!isVisible}
                autoCapitalize="none"
                autoComplete="current-password"
                accessibilityLabel="Current password"
                error={problem?.field === "current" ? problem.message : null}
                trailing={eye}
              />
            </View>

            <View style={styles.group}>
              <Text style={styles.label}>New password</Text>
              <Field
                value={next}
                onChangeText={setNext}
                editable={!isSaving}
                secureTextEntry={!isVisible}
                autoCapitalize="none"
                autoComplete="new-password"
                placeholder={`At least ${PASSWORD_MIN} characters`}
                accessibilityLabel="New password"
                error={problem?.field === "next" ? problem.message : null}
              />
            </View>

            <View style={styles.group}>
              <Text style={styles.label}>Confirm new password</Text>
              <Field
                value={confirm}
                onChangeText={setConfirm}
                editable={!isSaving}
                secureTextEntry={!isVisible}
                autoCapitalize="none"
                autoComplete="new-password"
                accessibilityLabel="Confirm new password"
                error={problem?.field === "confirm" ? problem.message : null}
              />
            </View>

            <Button label="Change Password" onPress={() => void handleSave()} isPending={isSaving} />
            {problem?.field === "form" ? <FieldError message={problem.message} /> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    // Transparent: the navigator theme paints the page white.
  },
  form: {
    paddingHorizontal: 24,
    paddingTop: 8,
    gap: 16,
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
  eyeIcon: {
    // Tertiary text. Read by the `Ionicons` `color` prop.
    color: TEXT_TERTIARY,
  },
  done: {
    gap: 16,
    paddingTop: 16,
  },
  doneText: {
    textAlign: "center",
    fontSize: 16,
    lineHeight: 22,
    fontFamily: "Figtree_400Regular",
    // Secondary text.
    color: "#4C5566",
  },
});
