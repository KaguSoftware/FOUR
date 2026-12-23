import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";

import { Button } from "@/components/button";
import { field, fieldTint } from "@/components/fields";
import { Body, GoogleMark, Label, Logo, Rule } from "@/components/ui";
import { googleSignin } from "@/lib/google-native";
import { signInWithApple, signInWithGoogle } from "@/lib/oauth";
import { supabase } from "@/lib/supabase";
import { color, radius, space } from "@/theme";

// Closes the auth popup on platforms where the browser hands control back
// without resolving the session itself. A no-op everywhere else.
WebBrowser.maybeCompleteAuthSession();

const android = Platform.OS === "android";

// Google's branded button, or null where the native module is absent (Expo
// Go) — the screen then falls back to its own quiet button, matching what
// the sign-in flow actually does there (the browser round trip).
const GoogleSigninButton = googleSignin()?.GoogleSigninButton ?? null;

type Mode = "in" | "up";

type ProviderResult = {
  ok: boolean;
  reason?: string;
  canceled?: boolean;
  detail?: string;
};

/**
 * Sign in, or create an account.
 *
 * Both are the same two fields, so they are one screen with a mode rather than
 * two routes. Nothing here decides where you land afterwards — the root layout
 * reads the session and whether the account is onboarded, so a session created
 * any way at all (password, Apple, Google, an emailed code) takes the same
 * route without this file knowing about it.
 *
 * Apple renders Apple's own button — the HIG requires it, and review checks.
 * It only appears when the device can actually do it, so Android and old iOS
 * simply never see the option rather than seeing it fail.
 */
export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [appleReady, setAppleReady] = useState(false);

  useEffect(() => {
    if (Platform.OS === "ios") {
      AppleAuthentication.isAvailableAsync().then(setAppleReady);
    }
  }, []);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      if (mode === "in") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) setError(error.message.toLowerCase());
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        // Say where the confirmation link should land. Without this, Supabase
        // falls back to the project's Site URL — which belongs to the WEB app,
        // so a phone signup would confirm the account and then dump the user in
        // a browser. `createURL` resolves to `uptime://auth/callback` in a real
        // build and the `exp://` LAN form in Expo Go; both are allowlisted.
        options: { emailRedirectTo: Linking.createURL("auth/callback") },
      });
      if (error) return setError(error.message.toLowerCase());

      // With email confirmation on, signUp returns a user but no session.
      // Saying so is the honest answer; silently doing nothing looks broken.
      if (!data.session) {
        setNotice(`Confirmation sent to ${email.trim()}. Open it on this device.`);
        // Leave the screen in the state they will come back to: signing IN,
        // with the password cleared. The notice used to REPLACE the whole
        // form, which stranded people on a screen with nothing tappable.
        setMode("in");
        setPassword("");
      }
    } finally {
      setBusy(false);
    }
  }

  async function withProvider(run: () => Promise<ProviderResult>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);

    let res: ProviderResult;
    try {
      res = await run();
    } catch (e) {
      // The browser round trip has no internal try/catch, and both
      // `openAuthSessionAsync` and `Linking.parse` can throw. Without this the
      // throw escapes, `busy` stays true, and BOTH provider buttons are dead
      // until the process restarts.
      res = { ok: false, reason: "sign-in failed", detail: String(e) };
    } finally {
      setBusy(false);
    }

    if (res.ok) return;

    // Deliberately NOT `__DEV__`-gated, and there is no babel config in this
    // project stripping console calls, so this reaches logcat from a release
    // build too — `adb logcat -s ReactNativeJS:V` is the cheapest way to read
    // the full detail off a device that is not a dev machine.
    //
    // Before the cancellation check: when the native attempt fails and the
    // user then closes the browser it fell through to, the result is a cancel
    // whose detail still carries the native failure.
    if (res.detail) console.warn("[oauth]", res.reason, res.detail);

    // Closing the sheet is a decision, not a failure.
    if (res.canceled) return;

    // The full detail stays development-only: the web path's copy carries the
    // landing URL, which can hold a live authorization code and is not
    // something to paint on a stranger's screen. The Play Services status code
    // IS safe to show, and without it a release-build tester can only report a
    // Java class name — which is exactly how this flow stayed undiagnosable on
    // a device through two wrong theories.
    const gms = res.detail?.match(/\bgms=(\d+)\b/)?.[1];
    setError(
      __DEV__ && res.detail
        ? `${res.reason ?? "sign-in failed"}\n${res.detail}`
        : [res.reason ?? "sign-in failed", gms && `(code ${gms})`]
            .filter(Boolean)
            .join(" "),
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: color.bg }}
    >
      <ScrollView
        // JS owns the insets, same as `Screen` — left automatic, UIKit adds its
        // own keyboard inset on top of the KAV's padding a frame late, and the
        // two fighting is the keyboard/QuickType-bar twitch while typing.
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: space[5],
          paddingTop: insets.top + space[12],
          paddingBottom: insets.bottom + space[6],
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Logo width={88} />
        <View style={{ height: space[10] }} />

        {/* The notice lives INSIDE the form, not instead of it. It used to be
            the other arm of a ternary wrapping every control on this screen,
            so confirming a sign-up left the user looking at a logo and one
            dim sentence with nothing to tap and no way back. */}
        <View style={{ gap: space[3] }}>
          {notice && <Body tone="dim">{notice}</Body>}

          <TextInput
            {...fieldTint}
            value={email}
            onChangeText={setEmail}
            placeholder="email"
            placeholderTextColor={color.inkMute}
            accessibilityLabel="Email"
            autoCapitalize="none"
            // An email never wants QuickType. Leaving these on made iOS
            // show/hide the suggestion bar while typing, and every toggle
            // re-fires keyboardWillShow — half of the twitch.
            autoCorrect={false}
            spellCheck={false}
            autoComplete="email"
            keyboardType="email-address"
            inputMode="email"
            textContentType="emailAddress"
            returnKeyType="next"
            style={[field, { backgroundColor: color.surface }]}
          />
          <TextInput
            {...fieldTint}
            value={password}
            onChangeText={setPassword}
            placeholder="password"
            placeholderTextColor={color.inkMute}
            accessibilityLabel="Password"
            secureTextEntry
            autoCapitalize="none"
            // Tells the password manager to offer a generated password on
            // sign-up and the saved one on sign-in.
            autoComplete={mode === "up" ? "new-password" : "current-password"}
            textContentType={mode === "up" ? "newPassword" : "password"}
            onSubmitEditing={submit}
            returnKeyType="go"
            style={[field, { backgroundColor: color.surface }]}
          />

          {error && (
            <Body tone="down" accessibilityRole="alert">
              {error}
            </Body>
          )}

          <Button
            title={mode === "in" ? "sign in" : "create account"}
            onPress={submit}
            busy={busy}
            tall
          />

          {/* The two email alternatives, as real controls splitting the
              width. They were `TextButton`s — 12px grey text with no box —
              and read as a caption under the CTA rather than as two things
              you could tap. `subtle` keeps them a clear step below the 56pt
              primary while still being unmistakably buttons.

              The emailed code doubles as the forgot-password path: sign in
              with the code, then set a new password in Settings. */}
          <View style={{ flexDirection: "row", gap: space[3] }}>
            <View style={{ flex: 1 }}>
              <Button
                title={mode === "in" ? "create account" : "sign in"}
                variant="subtle"
                onPress={() => {
                  setMode(mode === "in" ? "up" : "in");
                  setError(null);
                }}
              />
            </View>

            <View style={{ flex: 1 }}>
              <Button
                title="email a code"
                variant="subtle"
                onPress={() =>
                  router.push({
                    pathname: "/email-otp",
                    params: { email: email.trim() },
                  })
                }
              />
            </View>
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space[3],
              marginVertical: space[2],
            }}
          >
            <Rule style={{ flex: 1 }} />
            <Label>or</Label>
            <Rule style={{ flex: 1 }} />
          </View>

          {appleReady && (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={
                mode === "up"
                  ? AppleAuthentication.AppleAuthenticationButtonType.CONTINUE
                  : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
              }
              buttonStyle={
                AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
              }
              cornerRadius={radius.md}
              onPress={() => withProvider(signInWithApple)}
              style={{ height: 48 }}
            />
          )}

          {/* Google's own button on Android, for the same reason Apple's is
              Apple's above: the vendor's branding guidelines ask for it,
              store review checks, and on Android it is also the button
              users recognise as "the account sheet opens".

              Elsewhere — iOS, and any Android without Play Services — we
              draw it ourselves, because the native module is not there to
              draw it for us. It still has to BE Google's button: their mark,
              their wording, on white. Until 2026-08-04 this branch was the
              app's own grey button reading "continue with google" with no
              logo at all, sitting directly under Apple's white branded one,
              which is both the visual mismatch and a guidelines failure. */}
          {android && GoogleSigninButton ? (
            <GoogleSigninButton
              size={GoogleSigninButton.Size.Wide}
              color={GoogleSigninButton.Color.Dark}
              onPress={() => withProvider(signInWithGoogle)}
              disabled={busy}
              // The button renders at a fixed intrinsic size; stretching the
              // wrapper and centring keeps it on the column's axis rather
              // than pinned left against full-width neighbours.
              style={{ alignSelf: "center", height: 48 }}
            />
          ) : (
            <Button
              // Google's guidelines fix this string. It is the one place the
              // app's lowercase convention yields — a vendor's wording is
              // not ours to restyle, any more than their mark is.
              title="Sign in with Google"
              icon={<GoogleMark size={18} />}
              variant="provider"
              onPress={() => withProvider(signInWithGoogle)}
              disabled={busy}
            />
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
