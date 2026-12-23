import { useState } from "react";
import { I18nManager, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Stack } from "expo-router/stack";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
} from "@expo-google-fonts/inter";
import { ArchivoBlack_400Regular } from "@expo-google-fonts/archivo-black";
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
} from "@expo-google-fonts/jetbrains-mono";

import { AnimatedSplash } from "@/components/animated-splash";
import { SnackbarProvider } from "@/components/snackbar";
import { SessionProvider, useSession } from "@/lib/session";
import { color } from "@/theme";

SplashScreen.preventAutoHideAsync();

/**
 * This app is LTR everywhere, on every device.
 *
 * Not a statement about who uses it — a statement about what it contains. Every
 * string here is English and the layout is full of things whose direction is
 * their MEANING: the day grid reads left-to-right as time, History's month
 * pager pages backwards through it, and the pixel wall fills in reading order.
 * Mirroring those would not translate the app, it would reverse the clock.
 *
 * Without this, a phone whose system language is RTL flips all of it — and the
 * first symptom is small and baffling rather than obviously a mirroring bug:
 * the sign-in password field types backwards. See `components/fields.ts`.
 *
 * At module scope, so it runs before the first render. **On Android this only
 * takes effect after a restart** — `I18nManager` writes a native flag that is
 * read at startup — so a reload will not show the change and is not evidence
 * that it failed.
 */
I18nManager.allowRTL(false);
I18nManager.forceRTL(false);

/**
 * A real native sheet, presented by the navigator rather than drawn by us:
 * `UISheetPresentationController` on iOS with its own detents and
 * drag-to-dismiss, the platform equivalent on Android. `fitToContents` means
 * it is exactly as tall as what it holds.
 *
 * **`contentStyle` must be the sheet's own surface, not the app background.**
 * The screen paints the full sheet including the strip behind the home
 * indicator, and inheriting the darker page background left a black bar under
 * the content — the sheet looked like it stopped early. Each sheet also pads
 * its own bottom inset so nothing sits under the indicator.
 */
const SHEET = {
  presentation: "formSheet",
  sheetAllowedDetents: "fitToContents",
  sheetGrabberVisible: true,
  sheetCornerRadius: 16,
  headerShown: false,
  contentStyle: { backgroundColor: color.surface },
} as const;

/**
 * Native chrome — headers, back buttons, sheet and screen backgrounds — is
 * themed through the navigator's `screenOptions` below rather than a
 * ThemeProvider. Every surface this app shows is set explicitly there, so
 * nothing falls back to a system default.
 */
export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    ArchivoBlack_400Regular,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  return (
    // Required for `GestureDetector` to receive anything — expo-router's
    // `ExpoRoot` does NOT provide this, so without it the lever drag gesture
    // silently never activates. (The native stack's edge-swipe is unaffected:
    // that one is handled natively by react-native-screens.)
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SessionProvider>
        <StatusBar style="light" />
        {/* Above the navigator, so a snackbar raised from a sheet or a pushed
            screen is neither clipped by it nor dismissed with it. On iOS
            only the quiet notice reaches it — `useNotify` goes straight to
            `Alert` there. */}
        <SnackbarProvider>
          <RootNavigator fontsLoaded={fontsLoaded} />
        </SnackbarProvider>
      </SessionProvider>
    </GestureHandlerRootView>
  );
}

/**
 * The gate, declared rather than imperative.
 *
 * `Stack.Protected` removes the whole branch from the navigation state when its
 * guard is false, so there is no window in which a signed-out user reaches the
 * dashboard via a deep link, and no redirect flash on launch. It replaces the
 * `requireStatus()` server-side redirect the web app uses — the same two
 * questions in the same order: is there a session, and is the account set up.
 */
function RootNavigator({ fontsLoaded }: { fontsLoaded: boolean }) {
  const { session, onboarded, loading } = useSession();

  // Both answers must be known before the first frame. Mounting the stack
  // early would show an empty navigator for the moment before the guards
  // resolve, which reads as a crash. Until then the animated splash covers
  // everything — it renders the same mark as the native splash, and it is
  // the one that calls `SplashScreen.hideAsync()`, from its own `onLayout`,
  // so the native image is only dropped once its twin is actually painted.
  const ready = fontsLoaded && !loading && (!session || onboarded !== null);
  const [splashDone, setSplashDone] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      {ready && <RootStack session={session} onboarded={onboarded} />}
      {!splashDone && (
        <AnimatedSplash canFinish={ready} onDone={() => setSplashDone(true)} />
      )}
    </View>
  );
}

function RootStack({
  session,
  onboarded,
}: {
  session: ReturnType<typeof useSession>["session"];
  onboarded: boolean | null;
}) {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: color.bg },
        headerTintColor: color.ink,
        headerTitleStyle: { fontFamily: "Inter_500Medium" },
        contentStyle: { backgroundColor: color.bg },
      }}
    >
      <Stack.Protected guard={!session}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={!!session && onboarded === false}>
        <Stack.Screen
          name="onboarding"
          options={{
            headerShown: false,
            // No swipe-back and no back button: there is nothing behind this
            // screen. The account has no levers until it completes.
            gestureEnabled: false,
          }}
        />
      </Stack.Protected>

      <Stack.Protected guard={!!session && onboarded === true}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* The lever sheet is a real native sheet, presented by the navigator
            rather than drawn by us: UISheetPresentationController on iOS with
            its own detents and drag-to-dismiss, the platform equivalent on
            Android. `fitToContents` means it is exactly as tall as the
            playbook it holds — a fixed detent would leave dead space for
            someone with one item and clip someone with three. */}
        <Stack.Screen name="log" options={SHEET} />
        {/* How a lever's activities are ordered. Over the log sheet or the
            activity editor. */}
        <Stack.Screen name="order" options={SHEET} />
        <Stack.Screen name="add-lever" options={SHEET} />
        {/* Read-only: what a tapped day held. */}
        <Stack.Screen name="day" options={SHEET} />
        {/* The note on an outage, and the dashboard's "?" list. */}
        <Stack.Screen name="outage" options={SHEET} />
        <Stack.Screen name="topics" options={SHEET} />
        {/* The tutorials, on made-up data. A full screen over the tabs, so
            there is no live tab bar to wander off on, and no swipe back: Back
            means one step here, and "exit" is on screen throughout. */}
        <Stack.Screen
          name="practice"
          options={{
            headerShown: false,
            gestureEnabled: false,
            animation: "fade",
          }}
        />
        {/* The activity editor, opened from the log sheet. A full-height
            modal, NOT the formSheet options above: its height changes as rows
            are added and deleted, and `fitToContents` measures once — a sheet
            would resize under the finger, the documented sheet-jolt. */}
        <Stack.Screen
          name="activities"
          options={{
            presentation: "modal",
            headerShown: false,
            contentStyle: { backgroundColor: color.bg },
          }}
        />
      </Stack.Protected>

      {/* Outside every guard, and deliberately LAST. The OAuth redirect can
          arrive in any auth state, so it must always resolve — but an
          unguarded screen declared before the branches becomes the initial
          route the moment its predecessors are guarded away, and a first
          sign-in lands on a blank screen instead of onboarding. Declared last,
          it is reachable by deep link and nothing else. */}
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
    </Stack>
  );
}
