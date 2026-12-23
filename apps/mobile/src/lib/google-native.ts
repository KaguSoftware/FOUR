import Constants from "expo-constants";

/**
 * The Google Sign-In native module, loaded lazily — or `null` in Expo Go.
 *
 * `@react-native-google-signin/google-signin` calls
 * `TurboModuleRegistry.getEnforcing("RNGoogleSignin")` the moment its JS is
 * first executed, and that module is not compiled into Expo Go's binary. A
 * static `import` therefore crashes the whole app at bundle-eval time before
 * a single screen renders.
 *
 * Metro still bundles the package (a `require` call is followed statically),
 * but its module body only RUNS on the first call, so gating the call is
 * enough. In Expo Go (`executionEnvironment === "storeClient"`) we never make
 * it: Google sign-in falls back to the browser round trip in `oauth.ts`, and
 * the sign-in screen renders its own quiet button instead of Google's.
 *
 * A dev build is still the real test vehicle, and the native flow needs one.
 * This only stops the missing module from taking the whole app down with it
 * when someone opens Expo Go anyway.
 *
 * What this module provides on the free tier is the deprecated
 * `com.google.android.gms.auth.api.signin` intent flow, **not** Credential
 * Manager. `GoogleOneTapSignIn` is not exported at this licence tier.
 */
type GoogleSigninModule = typeof import("@react-native-google-signin/google-signin");

let mod: GoogleSigninModule | null | undefined;

export function googleSignin(): GoogleSigninModule | null {
  if (mod !== undefined) return mod;
  if (Constants.executionEnvironment === "storeClient") {
    mod = null;
  } else {
    try {
      // A synchronous, conditional load is the point: a static `import` runs
      // the module body at startup (see above), and `import()` is async while
      // the sign-in screen asks for this synchronously.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      mod = require("@react-native-google-signin/google-signin");
    } catch {
      // A binary that predates the module (an old dev build) throws the
      // same getEnforcing error; degrade the same way Expo Go does.
      mod = null;
    }
  }
  return mod ?? null;
}
