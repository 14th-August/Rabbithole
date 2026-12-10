/*
 * Date: 2026-10-30
 * The app shell: mounts session state and guards the two halves of the routes.
 * Every screen in src/app renders inside this.
 */

import { BodoniModa_600SemiBold, BodoniModa_700Bold } from "@expo-google-fonts/bodoni-moda";
import {
  Figtree_400Regular,
  Figtree_400Regular_Italic,
  Figtree_500Medium,
  Figtree_600SemiBold,
  Figtree_700Bold,
} from "@expo-google-fonts/figtree";
import { useFonts } from "expo-font";
import { DefaultTheme, Stack, ThemeProvider, type Theme } from "expo-router";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";

import { BootScreen } from "@/components/BootScreen";
import { WelcomeOverlay } from "@/components/WelcomeOverlay";
import { usePresenceHeartbeat } from "@/lib/hooks";
import { OverlayProvider } from "@/lib/overlay";
import { SavesProvider } from "@/lib/saves";
import { supabase } from "@/lib/supabase";
import { SessionProvider, useSession } from "@/lib/verification";

/** React Navigation's theme with a white background. Its default grey is
 *  painted by the navigator container itself, under every screen, so this is
 *  the one place the page white lives. */
const NAVIGATION_THEME: Theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: "#FFFFFF" },
};

/*
 * Def: RootLayout
 * Desc: Mounts session state once for the whole app. Nothing else in src/app
 * may navigate on sign-in or sign-out -- changing the session flips the guards
 * below and the router swaps groups itself, so a manual router.replace races it.
 * GestureHandlerRootView wraps everything -- gesture-handler v2+ requires it
 * somewhere near the root, and a flex: 1 style is not optional: without it
 * the view collapses to content size and gestures silently stop working
 * outside that box.
 * Return: the gesture root wrapping the session provider wrapping the root navigator.
 */
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.gestureRoot}>
      <SessionProvider>
        <RootNavigator />
      </SessionProvider>
    </GestureHandlerRootView>
  );
}

/*
 * Def: RootNavigator
 * Desc: Chooses which half of the route tree is reachable. Split out from
 * RootLayout because useSession has to run INSIDE the provider, and a component
 * cannot consume a context it renders itself.
 * Return: the root Stack, plus the welcome overlay when signed in.
 */
function RootNavigator() {
  /* useSession returns { session, profile, isLoading, isVerified }.
     `session` is the raw Supabase session or null; `profile` is the matching
     profiles row and can be null even when session is set, because it loads
     separately. Only `isLoading` says whether the stored token has been read
     off disk yet. */
  const { session, profile, isLoading, isProfileLoading, mustChangePassword } = useSession();

  // Feeds the presence dot others see on this user's profile.
  usePresenceHeartbeat(supabase, session?.user.id ?? null);

  // The headings' serif (the VIU logo's) and Figtree for everything else (the
  // nearest free match to viu.ca's Proxima Nova). Held behind the boot screen
  // so no text draws in the system font and then jumps; a load error falls
  // back to the system font rather than holding the app on the splash.
  const [fontsLoaded, fontError] = useFonts({
    BodoniModa_600SemiBold,
    BodoniModa_700Bold,
    Figtree_400Regular,
    Figtree_400Regular_Italic,
    Figtree_500Medium,
    Figtree_600SemiBold,
    Figtree_700Bold,
  });

  // That read is asynchronous, so rendering the navigator first would show the
  // sign-in screen for a frame and then yank a signed-in user out of it.
  // Also held while a fresh sign-in's profile loads: the reset gate reads it,
  // and opening the tabs first would flash them at someone mid-reset.
  if (isLoading || isProfileLoading || (!fontsLoaded && fontError === null)) {
    return <BootScreen />;
  }

  const isSignedIn = session !== null;
  // A password reset admits one route until the new password is saved.
  const isInApp = isSignedIn && !mustChangePassword;
  const home = mustChangePassword ? "/change-password" : "/";

  return (
    <ThemeProvider value={NAVIGATION_THEME}>
      {/* Here, not around the tabs: the profile screens are root routes and
          show the same cards, hearts and detail sheet as Discover, which
          need one shared save state and one overlay flag across all of them. */}
      <SavesProvider>
        <OverlayProvider>
          <Stack
            screenOptions={{
              headerShown: false,
              // Signing in or out swaps a whole route group. Sliding an entire app
              // section in looks like a stall, so the new group is simply there.
              animation: "none",
              contentStyle: styles.content,
            }}
          >
            <Stack.Protected guard={!isSignedIn} redirectTo={home}>
              <Stack.Screen name="(auth)" />
            </Stack.Protected>

            <Stack.Protected guard={isSignedIn} redirectTo="/sign-in">
              <Stack.Screen
                name="change-password"
                // Mid-reset this is the whole app; a swipe back has nowhere to go.
                options={{ gestureEnabled: !mustChangePassword }}
              />
            </Stack.Protected>

            <Stack.Protected guard={isInApp} redirectTo={isSignedIn ? home : "/sign-in"}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="profile" />
              <Stack.Screen name="edit-profile" />
              <Stack.Screen name="conversation/[id]" />
              <Stack.Screen name="notifications" />
              <Stack.Screen name="user/[id]" />
              <Stack.Screen name="edit/[id]" />
            </Stack.Protected>
          </Stack>
        </OverlayProvider>
      </SavesProvider>

      {isInApp && session !== null ? (
        <WelcomeOverlay userId={session.user.id} name={profile?.username ?? "there"} />
      ) : null}
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  gestureRoot: {
    flex: 1,
  },
  content: {
    // Transparent, so the theme's white behind the navigator shows on every
    // screen; a page only paints where it means a surface (a card).
    backgroundColor: "transparent",
  },
});
