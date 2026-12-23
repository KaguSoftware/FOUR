import { useCallback } from "react";
import { BackHandler, Platform } from "react-native";
import { useFocusEffect } from "expo-router";

/**
 * Android's Back, for a screen that holds its own steps.
 *
 * Almost nothing in this app needs this: routes are on a native stack, so Back
 * pops a screen, the predictive-Back peek animates, and none of it is written
 * here. Two screens are different, and both were broken because of it — each
 * runs a multi-step flow inside ONE route, so the navigator sees a single
 * screen and Back leaves the whole thing regardless of which step you are on.
 *
 * - **Onboarding.** `gestureEnabled: false` in the root layout blocks the iOS
 *   edge-swipe and has no effect whatsoever on the Android Back button, so
 *   Back on step 3 of 4 signed the user out of a setup they had not finished.
 * - **The tutorials** (`app/practice.tsx`). Dozens of steps in one route; Back
 *   would leave the whole thing from the second one.
 *
 * Home uses it too, for a mode rather than a step: Back ends lever editing, and
 * puts a hint away, before it is allowed to leave the app.
 *
 * On Android, Back means "up one step" — the step is the unit of navigation
 * the user perceives, not the route. Returning `true` says the press was
 * handled and stops it propagating; returning `false` lets the system do
 * whatever it would have.
 *
 * **iOS mounts nothing.** There is no hardware Back there, the listener would
 * never fire, and `BackHandler` on iOS is a documented no-op — but not
 * subscribing at all is the honest version.
 *
 * **Only while the screen is focused.** Tabs stay mounted when you leave them,
 * and a sheet pushed over Home leaves Home mounted underneath. A handler that
 * kept listening there would take Back from whatever is actually on screen:
 * Back on Home would dismiss, unseen, a hint left open on History.
 */
export function useAndroidBack(handler: () => boolean) {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      const sub = BackHandler.addEventListener("hardwareBackPress", handler);
      return () => sub.remove();
    }, [handler]),
  );
}

/**
 * Close the current screen, once, safely.
 *
 * A bare `router.back()` raises "GO_BACK was not handled by any navigator" when
 * there is nothing to go back to — which is exactly what a second press on a
 * button that closes its screen produces while the first is still working: the
 * first pop has landed, so the second has no screen to leave. It is a
 * development-only warning, but it is also a real double dismissal. Falling
 * back to home makes the worst case a no-op rather than a stray pop.
 */
export function leaveScreen(router: {
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: "/") => void;
}) {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}
