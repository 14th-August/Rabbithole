/** 
 * Date: 2026-10-27
 * Sign In Page for the mobile application
 * Uses built in Supabase Auth for email and password authentication.
 * Users must use VIU email, safety checks are constant here
**/

import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import logo from "@/assets/images/logo-round.png";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { FieldError } from "@/components/FieldError";
import { isValidEmail, signIn } from "@/lib/verification";
import { supabase } from "@/lib/supabase";
import { useAsync } from "@/lib/hooks";

const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

/** Grows the 18pt "Forgot password?" line to the 44pt tap floor. */
const LINK_HIT_SLOP = { top: 13, bottom: 13, left: 8, right: 8 };

/*
* Shape of the SignInForm object to send to supabase
*/
interface SignInForm {
  email: string;
  password: string;
}

/*
* Def: SignIn
* Desc: Email and password, checked on submit. Holds the form, which field is
* wrong, and the in-flight state. Does not navigate on success -- storing the
* session flips the root layout's guard, and routing by hand would race it.
* Return: the sign-in screen.
*/
export default function SignIn() {
  const router = useRouter();

  const [form, setForm] = useState<SignInForm>({ email: "", password: "" });
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  // Which field is wrong, not just that something is. Reddening every input
  // because one is malformed makes the user hunt for the problem the UI already
  // knows the location of.
  const [fieldError, setFieldError] = useState<{ field: "email"; message: string } | null>(null);

  // The client is bound once here. `signIn` takes it as an argument so it can
  // run outside the app, but a screen only ever has the one.
  const submit = useAsync((input: SignInForm) => signIn(supabase, input));

  const isComplete = form.email.trim() !== "" && form.password !== "";
  const canSubmit = isComplete && !submit.isPending;

  // `submit.error` is form-level and goes in the banner; `fieldError` is "fix
  // this input" and renders against it. The server error marks NO field on
  // purpose: GoTrue returns `invalid_credentials` for a wrong password and an
  // unknown address alike, so sign-in cannot reveal which addresses exist.

  /*
  * Def: updateField
  * Desc: Patches one field and clears both error sources, so a retry starts
  * clean rather than under red text about the previous attempt.
  * Return: nothing; sets state.
  */
  function updateField(patch: Partial<SignInForm>) {
    setForm({ ...form, ...patch });
    setFieldError(null);
    submit.clearError();
  }

  async function handleSubmit() {
    // Checked on submit rather than per keystroke: an address is malformed for
    // almost the whole time someone is typing it, so live validation would spend
    // most of its life being wrong out loud.
    if (!isValidEmail(form.email)) {
      setFieldError({ field: "email", message: "Enter a valid email address." });
      return;
    }

    /* signIn resolves a SignInOutcome, a union tagged by `kind`:
       { kind: "signed-in" } or { kind: "needs-verification", email }.
       run() returns null instead when the call failed outright, and useAsync
       has already put that message in submit.error for the UI below. */
    const outcome = await submit.run(form);
    if (!outcome) return;

    if (outcome.kind === "needs-verification") {
      // The account exists but the address was never confirmed. Whatever code
      // was issued at signup has almost certainly expired, so /verify offers a
      // resend rather than this screen showing red text under the password.
      router.push({ pathname: "/verify", params: { email: outcome.email } });
      return;
    }

    // "signed-in" needs nothing here. Storing the session fires
    // `onAuthStateChange`, which flips the root layout's guard and swaps route
    // groups; navigating manually would race that swap.
  }

  return (
    // Deliberately not a ScrollView. This screen is short enough to fit, and a
    // scroller here costs a second scrollable view mounted during the push to
    // /sign-up. The layout's KeyboardAvoidingView still lifts it clear of the
    // keyboard.
    <View style={styles.screen}>
      <Image
        source={logo}
        style={styles.logo}
        contentFit="cover"
        // Decorative: the heading directly below already names the app, so
        // announcing the logo too would only repeat it to a screen reader.
        accessible={false}
      />

      <Text style={styles.title}>Welcome to Rabbithole!</Text>

      <Text style={styles.subtitle}>Buy and sell with students on your campus.</Text>

      <Field
        value={form.email}
        onChangeText={(email) => updateField({ email })}
        editable={!submit.isPending}
        placeholder="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        accessibilityLabel="Email address"
        // Only this field, and only when this field is the problem.
        error={fieldError !== null ? fieldError.message : null}
        style={styles.firstField}
      />

      <Field
        value={form.password}
        onChangeText={(password) => updateField({ password })}
        editable={!submit.isPending}
        placeholder="Password"
        secureTextEntry={!isPasswordVisible}
        autoCapitalize="none"
        autoComplete="current-password"
        accessibilityLabel="Password"
        style={styles.field}
        trailing={
          <Pressable
            onPress={() => setIsPasswordVisible(!isPasswordVisible)}
            accessibilityRole="button"
            accessibilityLabel={isPasswordVisible ? "Hide password" : "Show password"}
            hitSlop={HIT_SLOP}
          >
            <Ionicons
              name={isPasswordVisible ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={styles.passwordToggleIcon.color}
            />
          </Pressable>
        }
      />

      <Pressable
        onPress={() =>
          router.push({ pathname: "/forgot-password", params: { email: form.email.trim() } })
        }
        disabled={submit.isPending}
        accessibilityRole="link"
        accessibilityLabel="Forgot password?"
        hitSlop={LINK_HIT_SLOP}
        style={styles.forgot}
      >
        <Text style={styles.forgotText}>Forgot password?</Text>
      </Pressable>

      {/*
        Same inline treatment as a field error, but attached to no field. The
        server returns `invalid_credentials` for a wrong password and an unknown
        address alike — deliberately, so sign-in cannot enumerate accounts — so
        reddening an input would claim to know what the API refused to say.
      */}
      {submit.error !== null ? <FieldError message={submit.error} /> : null}

      <Button
        label="Log in"
        onPress={handleSubmit}
        disabled={!canSubmit}
        isPending={submit.isPending}
        style={styles.submit}
      />

      <View style={styles.footer}>
        <Text style={styles.footerText}>Don&apos;t have an account? </Text>
        <Link href="/sign-up" style={styles.footerLink}>
          Sign up
        </Link>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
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
    // Secondary text, a step down from the title above it.
    color: "#4C5566",
    marginTop: 4,
  },
  firstField: {
    marginTop: 32,
  },
  field: {
    marginTop: 12,
  },
  forgot: {
    alignSelf: "flex-end",
    marginTop: 12,
  },
  forgotText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_500Medium",
    // Brand blue, as the Sign up link.
    color: "#023b8b",
  },
  submit: {
    marginTop: 24,
  },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    marginTop: 24,
  },
  footerText: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    // Secondary text - the sentence, not the link beside it.
    color: "#4C5566",
  },
  footerLink: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    // Brand blue. The same literal as the Button fill and the back arrow.
    color: "#023b8b",
  },
  passwordToggleIcon: {
    // Secondary text. Not a layout style - `Ionicons` takes a `color` prop,
    // and the glyph must not compete with what is typed beside it.
    color: "#4C5566",
  },
});
