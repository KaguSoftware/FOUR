import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import { googleSignin } from "./google-native";
import { supabase } from "./supabase";

/**
 * Third-party sign-in. Both providers end at a Supabase session, so the root
 * layout's `Stack.Protected` gate does the navigation — nothing here routes.
 *
 * `canceled: true` marks the user closing the dialog themselves. That is not
 * an error and must not be rendered as one; the screen ignores it.
 *
 * `detail` carries the redirect URL and the browser's verdict. Anything that
 * is not a plain user cancellation must be able to say where it actually
 * went, or a redirect landing somewhere unexpected shows nothing at all.
 *
 * `supabase: true` marks a failure that happened AFTER the provider handed us
 * a valid identity token — Supabase itself rejected it. It exists so the
 * Android fallback below can tell "Google refused" (worth retrying through
 * another door) from "Google succeeded and Supabase said no" (retrying just
 * fails twice).
 */
export type OAuthResult =
  | { ok: true }
  | {
      ok: false;
      reason: string;
      canceled?: boolean;
      detail?: string;
      supabase?: boolean;
      /** No network. Another way in would fail the same way. */
      offline?: boolean;
    };

/**
 * Sign in with Apple, via the native sheet.
 *
 * The nonce dance: Apple embeds whatever nonce the request carries verbatim in
 * the identity token, and Supabase compares the token's claim against the
 * SHA-256 of the raw nonce it is given. So the HASH goes to Apple and the RAW
 * value goes to Supabase, and a stolen token cannot be replayed against a
 * different sign-in attempt.
 *
 * Expo Go caveat: the token's audience is Expo Go's own bundle id, so the
 * Supabase Apple provider must list `host.exp.Exponent` alongside
 * `com.kagusoftware.uptime` or verification fails with a reason that names
 * the audience.
 */
export async function signInWithApple(): Promise<OAuthResult> {
  const rawNonce = Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce,
  );

  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "ERR_REQUEST_CANCELED") {
      return { ok: false, reason: "canceled", canceled: true };
    }
    return { ok: false, reason: String(e) };
  }

  if (!credential.identityToken) {
    return { ok: false, reason: "Apple returned no identity token." };
  }

  const { error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: credential.identityToken,
    nonce: rawNonce,
  });
  if (error) return { ok: false, reason: error.message, supabase: true };
  return { ok: true };
}

/**
 * Sign in with Google.
 *
 * iOS always takes the browser round trip. Android tries the native Play
 * Services flow first and falls back to the browser when it cannot deliver.
 *
 * **The fallback is the load-bearing part.** The browser round trip
 * authenticates against the WEB client through Supabase's own server-side
 * callback, which makes it blind to the Android OAuth client, to the
 * package + SHA-1 pair, and to which key signed the installed binary. Those
 * are exactly the things that differ between a sideloaded EAS-signed APK and
 * the same app re-signed by Play App Signing — so when the native path breaks
 * on a store build, this is the path that still works.
 *
 * Two native results must NOT fall through. A cancellation is a decision, and
 * popping an unrequested Custom Tab at someone who just closed the sheet is
 * worse than doing nothing. A Supabase rejection means Google already
 * succeeded — going round again just fails twice, more slowly.
 *
 * `prompt=select_account` on the browser path is not optional. The auth
 * session shares Safari's cookie jar, so without it an existing Google session
 * is chosen silently and the user never learns WHICH account they signed up
 * with — which then breaks every screen that names their address back to them,
 * and makes "why is my data missing" unanswerable. The alternative,
 * `preferEphemeralSession`, gets the picker by discarding the shared session
 * entirely and costs a full password login every time; too harsh for the
 * problem.
 */
export async function signInWithGoogle(): Promise<OAuthResult> {
  if (Platform.OS !== "android") return signInWithGoogleWeb();

  const native = await signInWithGoogleNative();

  // Anything the browser cannot improve on goes straight back to the caller.
  // That includes no network: opening a browser onto a dead connection only
  // replaces a clear "no connection" with a page that will not load.
  if (
    native !== null &&
    (native.ok ||
      native.canceled === true ||
      native.supabase === true ||
      native.offline === true)
  ) {
    return native;
  }

  // Keep the native verdict. Without this the fallback silently erases the
  // only evidence of the failure it is papering over, and the next person to
  // debug this sees a browser error with no hint that a native attempt came
  // first and lost.
  const nativeDetail = native !== null && !native.ok ? native.detail : undefined;

  const web = await signInWithGoogleWeb();
  if (web.ok) return web;

  // The browser's reason, because the browser is the attempt the user just
  // watched fail. The native one survives in `detail`, which the sign-in
  // screen logs even when the browser was closed rather than failed.
  const detail = [nativeDetail, web.detail].filter(Boolean).join(" · ");
  return { ...web, detail: detail || undefined };
}

/**
 * Google Play Services hands back a status integer, and the React Native
 * bridge stringifies the Java class name around it — `PromiseImpl` stamps
 * `throwable.javaClass.canonicalName` onto the error's `name`, and the
 * TurboModule path copies every property through verbatim. So an untouched
 * failure reads
 *
 *     com.google.android.gms.common.api.ApiException: INTERNAL_ERROR
 *
 * which is not a sentence anyone can act on, and is what a tester ends up
 * photographing. The number is the only part worth keeping, and it belongs in
 * `detail`, not in the user's face.
 *
 * Only one code gets its own sentence: `7`, no network, the one failure that
 * is returned to the user instead of falling through to the browser. Every
 * other code falls through, and the browser's own result is what gets shown.
 *
 * **Codes arrive as STRINGS.** `ErrorDto.kt` does `codeInt.toString()` and
 * `RNGoogleSigninModule` uses `String.valueOf(...)`, so `e.code === 8` never
 * matches anything. Compare against strings.
 */
const GMS_NETWORK_ERROR = "7";

/**
 * Sign in with Google on Android, via the legacy `GoogleSignIn` intent flow.
 *
 * **This is NOT Credential Manager**, whatever the shape of the button
 * suggests. The free tier of `@react-native-google-signin/google-signin`
 * exports `GoogleSignin` only — `GoogleOneTapSignIn`, which is the Credential
 * Manager API, sits behind the paid Universal Sign In licence. Under the hood
 * `GoogleSignin.signIn()` calls `getSignInIntent()` on
 * `play-services-auth:21.4.0` and launches a full-screen Play Services
 * activity. Google has deprecated this API; it still works, and there is no
 * published shutdown date, but do not describe it as the modern flow.
 *
 * The token path is the same one the Apple button already uses —
 * `signInWithIdToken` — so the session, the `Stack.Protected` gate and the
 * routing afterwards are unchanged. Nothing downstream knows which of the
 * three ways the session was created.
 *
 * **Returns `null`, distinctly from a failure, when the native path was never
 * ATTEMPTED.** That has four causes, not one: the module is absent from the
 * binary (Expo Go, or a dev build older than the dependency), the web client
 * id is unset, `configure` throws, or `hasPlayServices` throws. None of them
 * are the user's fault and none are worth showing; the caller falls back to
 * the web round trip, which needs nothing from Google's SDK.
 *
 * Needs `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` — the **Web** client ID from Google
 * Cloud, not the Android one. Android's own client is matched by package name
 * and SHA-1 certificate fingerprint and is never named in code; the web client
 * is the audience the returned `idToken` is minted for, and it is the value
 * Supabase's Google provider must list as an authorised client. Getting these
 * two confused fails with `DEVELOPER_ERROR` (code 10), which says nothing.
 */
async function signInWithGoogleNative(): Promise<OAuthResult | null> {
  // `null` in Expo Go, where the native module is not in the binary — the
  // same "not the user's fault" fallback as an unusable Play Services.
  const gsi = googleSignin();
  if (!gsi) return null;
  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = gsi;

  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  if (!webClientId) {
    // A build-configuration problem, not a user-facing one. Fall back rather
    // than show someone an error about an environment variable.
    if (__DEV__) {
      console.warn(
        "[oauth] EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID is unset — " +
          "falling back to the browser flow. See README.",
      );
    }
    return null;
  }

  try {
    // Idempotent, and cheap enough to do per attempt rather than keeping a
    // module-level "have I configured this yet" flag that a fast refresh
    // would desynchronise.
    GoogleSignin.configure({ webClientId });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  } catch {
    return null;
  }

  try {
    const response = await GoogleSignin.signIn();

    // This is the ONLY cancellation handler, and it has to be. The library
    // resolves a dismissed sheet to `{ type: "cancelled" }` through
    // `translateCancellationError` rather than rejecting, so the catch below
    // never sees `SIGN_IN_CANCELLED`. If a version bump ever changes that
    // contract, cancellations start arriving as generic failures below —
    // that is the symptom to look for.
    if (!isSuccessResponse(response)) {
      return { ok: false, reason: "canceled", canceled: true };
    }

    const idToken = response.data.idToken;
    if (!idToken) {
      return {
        ok: false,
        reason: "google returned no identity token",
        detail: "legacy GoogleSignIn intent flow; check the web client ID",
      };
    }

    const { error } = await supabase.auth.signInWithIdToken({
      provider: "google",
      token: idToken,
    });
    // Google already succeeded here. Marked so the caller does not send the
    // user round the browser flow to fail on the same token a second time.
    if (error) return { ok: false, reason: error.message, supabase: true };
    return { ok: true };
  } catch (e) {
    // The native module rejects the PREVIOUS promise when a second `signIn()`
    // starts, so a double tap lands here. Silent, and never a fall-through —
    // one attempt is already in flight.
    if (isErrorWithCode(e) && e.code === statusCodes.IN_PROGRESS) {
      return { ok: false, reason: "canceled", canceled: true };
    }

    const code = isErrorWithCode(e) ? String(e.code) : null;
    const offline = code === GMS_NETWORK_ERROR;
    return {
      ok: false,
      reason: offline
        ? "no connection to google. check the network and try again."
        : "google sign-in failed",
      offline,
      // `gms=` and not `code=` on purpose: the web path's detail carries a
      // landing URL that can contain an OAuth `code=` parameter, and the
      // sign-in screen greps this string to show the status code in release
      // builds. Two different things called `code` would leak the wrong one.
      detail: [code && `gms=${code}`, String(e)].filter(Boolean).join(" · "),
    };
  }
}

/**
 * The browser round trip. **iOS always, and Android's fallback.**
 *
 * Unchanged from what shipped — see the docblock above `signInWithGoogle` for
 * the `prompt=select_account` and `detail` reasoning, both of which cost a
 * debugging session to arrive at.
 */
async function signInWithGoogleWeb(): Promise<OAuthResult> {
  const redirectTo = Linking.createURL("auth/callback");

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data?.url) {
    return { ok: false, reason: error?.message ?? "No sign-in URL." };
  }

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== "success") {
    // Only `cancel` is unambiguously the user's own decision. Android returns
    // `dismiss` for the back button too, so it stays silent there — but on iOS
    // a user cancel is always `cancel`, which makes `dismiss` a real fault and
    // reporting it as a cancellation is how a broken redirect hides.
    const userClosed =
      result.type === "cancel" ||
      (Platform.OS === "android" && result.type === "dismiss");

    return {
      ok: false,
      reason: userClosed ? result.type : `Sign-in did not complete (${result.type}).`,
      canceled: userClosed,
      detail: `redirectTo=${redirectTo}`,
    };
  }

  const { queryParams } = Linking.parse(result.url);
  const code = typeof queryParams?.code === "string" ? queryParams.code : null;
  if (!code) {
    const described = queryParams?.error_description;
    return {
      ok: false,
      reason:
        typeof described === "string" ? described : "No code in the redirect.",
      // The landing URL is the single most useful fact when this fails, and
      // it is the one thing the old code threw away.
      detail: `redirectTo=${redirectTo} landed=${result.url}`,
    };
  }

  const { error: exchangeError } =
    await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) {
    return {
      ok: false,
      reason: exchangeError.message,
      detail: `redirectTo=${redirectTo}`,
      supabase: true,
    };
  }
  return { ok: true };
}
