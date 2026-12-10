/*
 * Date: 2026-12-10
 * Change Password -- /change-password, in the auth screens' logo-and-pill look.
 * Opened from the profile settings sheet, and the only route mid password reset.
*/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import logo from "@/assets/images/logo-round.png";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { FieldError } from "@/components/FieldError";
import { ScreenHeader } from "@/components/ScreenHeader";
import { supabase } from "@/lib/supabase";
import {
  changePassword,
  PASSWORD_MIN,
  setNewPassword,
  signOut,
  useSession,
  WRONG_CURRENT_PASSWORD,
} from "@/lib/verification";

/** Grows the 20pt eye glyph to the 44pt tap floor. */
const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

/** Which field a problem belongs to, so it renders under that field. */
type Problem = { field: "current" | "next" | "confirm" | "form"; message: string };

/*
* Def: ChangePassword
* Desc: Two modes. From settings it asks for the current password first, as
* changePassword checks it. Mid-reset (mustChangePassword) the emailed code
* already proved who this is, so there is no current field and no way back --
* only saving or signing out. Validates locally before any round trip.
* Return: the screen.
*/
export default function ChangePassword() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session, mustChangePassword, refreshProfile } = useSession();
  const email = session?.user.email ?? null;

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [isVisible, setIsVisible] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  // Which mode the save happened in. The gate clears mustChangePassword soon
  // after, and the done view must not switch modes under the reader.
  const [doneAs, setDoneAs] = useState<"settings" | "reset" | null>(null);

  const isReset = doneAs === "reset" || (doneAs === null && mustChangePassword);
  const isBusy = isSaving || isSigningOut;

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
    if (!isReset && current === "") {
      return { field: "current", message: "Enter your current password." };
    }
    if (next.length < PASSWORD_MIN) {
      return { field: "next", message: `Passwords are at least ${PASSWORD_MIN} characters.` };
    }
    if (!isReset && next === current) {
      return { field: "next", message: "Pick a password you aren't using now." };
    }
    if (confirm !== next) return { field: "confirm", message: "Those passwords don't match." };
    return null;
  }

  async function handleSave() {
    const found = validate();
    setProblem(found);
    if (found !== null || email === null) return;

    setIsSaving(true);
    const result = isReset
      ? await setNewPassword(supabase, { newPassword: next })
      : await changePassword(supabase, { email, currentPassword: current, newPassword: next });
    setIsSaving(false);

    if (result.error !== null) {
      const isCurrent = result.error === WRONG_CURRENT_PASSWORD;
      setProblem({ field: isCurrent ? "current" : "form", message: result.error });
      return;
    }

    setCurrent("");
    setNext("");
    setConfirm("");
    setDoneAs(isReset ? "reset" : "settings");
    // The server cleared must_change_password with the password; this is how
    // the root gate hears it.
    if (isReset) refreshProfile();
  }

  async function handleSignOut() {
    setIsSigningOut(true);
    const result = await signOut(supabase);
    if (result.error !== null) {
      setIsSigningOut(false);
      setProblem({ field: "form", message: result.error });
    }
    // Success needs nothing: the session clearing swaps to the auth screens.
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
    <View style={[styles.screen, isReset ? { paddingTop: insets.top } : null]}>
      {/* Mid-reset there is nowhere to go back to: this is the whole app. */}
      {isReset ? null : <ScreenHeader title="" onBack={goBack} right={null} />}

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Image source={logo} style={styles.logo} contentFit="cover" accessible={false} />

        {doneAs !== null ? (
          <View style={styles.done} accessibilityRole="alert">
            <Text style={styles.title}>
              {doneAs === "reset" ? "You're all set" : "Password changed"}
            </Text>
            <Text style={styles.subtitle}>
              {doneAs === "reset"
                ? "Your new password is saved. Use it next time you sign in."
                : "Your password has been changed."}
            </Text>
            {doneAs === "reset" ? (
              <Button
                label="Continue"
                onPress={() => router.replace("/")}
                // Held until the gate has heard the flag is clear; "/" would
                // bounce straight back here before then.
                disabled={mustChangePassword}
                isPending={mustChangePassword}
                style={styles.submit}
              />
            ) : (
              <Button label="Done" onPress={goBack} style={styles.submit} />
            )}
          </View>
        ) : (
          <>
            <Text style={styles.title}>
              {isReset ? "Choose a new password" : "Change your password"}
            </Text>
            <Text style={styles.subtitle}>
              {isReset
                ? "Your reset code checked out. Pick a new password to finish."
                : "Enter your current password, then the new one twice."}
            </Text>

            {isReset ? null : (
              <Field
                value={current}
                onChangeText={setCurrent}
                editable={!isBusy}
                placeholder="Current password"
                secureTextEntry={!isVisible}
                autoCapitalize="none"
                autoComplete="current-password"
                accessibilityLabel="Current password"
                error={problem?.field === "current" ? problem.message : null}
                trailing={eye}
                style={styles.firstField}
              />
            )}

            <Field
              value={next}
              onChangeText={setNext}
              editable={!isBusy}
              placeholder={`New password (${PASSWORD_MIN}+ characters)`}
              secureTextEntry={!isVisible}
              autoCapitalize="none"
              autoComplete="new-password"
              accessibilityLabel="New password"
              error={problem?.field === "next" ? problem.message : null}
              // The eye rides on the first field shown, whichever mode.
              trailing={isReset ? eye : undefined}
              style={isReset ? styles.firstField : styles.field}
            />

            <Field
              value={confirm}
              onChangeText={setConfirm}
              editable={!isBusy}
              placeholder="Confirm new password"
              secureTextEntry={!isVisible}
              autoCapitalize="none"
              autoComplete="new-password"
              accessibilityLabel="Confirm new password"
              error={problem?.field === "confirm" ? problem.message : null}
              style={styles.field}
            />

            {problem?.field === "form" ? <FieldError message={problem.message} /> : null}

            <Button
              label={isReset ? "Save new password" : "Change password"}
              onPress={() => void handleSave()}
              disabled={isSigningOut}
              isPending={isSaving}
              style={styles.submit}
            />

            {isReset ? (
              <Button
                variant="ghost"
                label="Sign out instead"
                onPress={() => void handleSignOut()}
                disabled={isSaving}
                isPending={isSigningOut}
                style={styles.secondary}
              />
            ) : null}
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
  body: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 999,
  },
  title: {
    textAlign: "center",
    fontSize: 24,
    lineHeight: 30,
    // The VIU logo's serif. Each weight is its own family, so no fontWeight.
    fontFamily: "BodoniModa_700Bold",
    letterSpacing: -0.3,
    // Primary text.
    color: "#12161D",
    marginTop: 24,
  },
  subtitle: {
    textAlign: "center",
    fontSize: 14,
    lineHeight: 19,
    fontFamily: "Figtree_400Regular",
    // Secondary text.
    color: "#4C5566",
    marginTop: 4,
  },
  firstField: {
    marginTop: 32,
  },
  field: {
    marginTop: 12,
  },
  submit: {
    marginTop: 24,
    alignSelf: "stretch",
  },
  secondary: {
    marginTop: 12,
  },
  done: {
    alignSelf: "stretch",
    alignItems: "center",
  },
  eyeIcon: {
    // Secondary text, as sign-in's eye. Read by the `Ionicons` `color` prop.
    color: "#4C5566",
  },
});
