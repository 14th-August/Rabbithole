/*
 * Date: 2026-12-10
 * Forgot Password -- /forgot-password: asks for the VIU address and emails a reset code.
 * Opened from sign-in's "Forgot password?"; hands off to /verify with purpose "recovery".
*/

import { Image } from "expo-image";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import logo from "@/assets/images/logo-round.png";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { useAsync } from "@/lib/hooks";
import { supabase } from "@/lib/supabase";
import { requestPasswordReset } from "@/lib/verification";

/*
* Def: ForgotPassword
* Desc: One field and one button. The email arrives prefilled when sign-in had
* one typed. Moves on to the code screen whatever the address, because the
* server answers "sent" for an unknown one too -- the screen must not be a way
* to test who has an account.
* Return: the screen.
*/
export default function ForgotPassword() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();

  const [email, setEmail] = useState(params.email ?? "");
  const send = useAsync((input: { email: string }) => requestPasswordReset(supabase, input));

  const canSubmit = email.trim() !== "" && !send.isPending;

  async function handleSend() {
    const sent = await send.run({ email });
    if (sent === null) return;

    router.push({ pathname: "/verify", params: { email: sent.email, purpose: "recovery" } });
  }

  return (
    <View style={styles.screen}>
      <Image source={logo} style={styles.logo} contentFit="cover" accessible={false} />

      <Text style={styles.title}>Reset your password</Text>

      <Text style={styles.subtitle}>
        Enter your @my.viu.ca address and we&rsquo;ll email you a 6-digit code.
      </Text>

      <Field
        value={email}
        onChangeText={(next) => {
          setEmail(next);
          send.clearError();
        }}
        editable={!send.isPending}
        placeholder="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        accessibilityLabel="Email address"
        error={send.error}
        style={styles.firstField}
      />

      <Button
        label="Send code"
        onPress={() => void handleSend()}
        disabled={!canSubmit}
        isPending={send.isPending}
        style={styles.submit}
      />

      <View style={styles.footer}>
        <Text style={styles.footerText}>Remembered it? </Text>
        <Link href="/sign-in" style={styles.footerLink}>
          Sign in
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
    // Secondary text.
    color: "#4C5566",
  },
  footerLink: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: "Figtree_400Regular",
    // Brand blue.
    color: "#023b8b",
  },
});
