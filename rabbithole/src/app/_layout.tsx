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

import { AppBackground } from "@/components/AppBackground";
import { BootScreen } from "@/components/BootScreen";
import { WelcomeOverlay } from "@/components/WelcomeOverlay";
import { SessionProvider, useSession } from "@/lib/verification";

/** React Navigation's theme with a transparent background. Its default grey
 *  is painted by the navigator container itself -- under every screen and
 *  over AppBackground -- so transparent pages alone still showed flat grey. */
const NAVIGATION_THEME: Theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: "transparent" },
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
      <AppBackground />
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
  const { session, profile, isLoading } = useSession();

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
  if (isLoading || (!fontsLoaded && fontError === null)) {
    return <BootScreen />;
  }

  const isSignedIn = session !== null;

  return (
    <ThemeProvider value={NAVIGATION_THEME}>
      <Stack
        screenOptions={{
          headerShown: false,
          // Signing in or out swaps a whole route group. Sliding an entire app
          // section in looks like a stall, so the new group is simply there.
          animation: "none",
          contentStyle: styles.content,
        }}
      >
        <Stack.Protected guard={!isSignedIn} redirectTo="/">
          <Stack.Screen name="(auth)" />
        </Stack.Protected>

        <Stack.Protected guard={isSignedIn} redirectTo="/sign-in">
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="profile" />
          <Stack.Screen name="conversation/[id]" />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="user/[id]" />
          <Stack.Screen name="edit/[id]" />
        </Stack.Protected>
      </Stack>

      {isSignedIn ? (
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
    // Transparent, so the one AppBackground behind the navigator shows on
    // every screen; a page only paints where it means a surface (a card).
    backgroundColor: "transparent",
  },
});
