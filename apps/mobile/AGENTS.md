# Expo HAS CHANGED

**This app targets Expo SDK 58** (React Native 0.88, React 19.3). Read the
exact versioned docs at https://docs.expo.dev/versions/v58.0.0/ before writing
any code.

**And trust the installed type definitions over the docs.** The prose docs and
any summary of them lag the package, and a doc lookup has already handed back a
confidently wrong API on this project. Every fact below was confirmed by
reading the `.d.ts` files under `node_modules` (hoisted to the repo root).

## SDK history

Built on 57, moved back to 54 on 2026-07-28 so it could run in the owner's
Expo Go, then moved to 58 on 2026-12-21. Expo Go stopped mattering on
2026-07-31 (below): every test is a dev build, so the SDK is no longer tied to
whatever Expo Go is installed.

**Node:** React Native 0.88 supports Node `^22.13`, `^24.3` or `>=26`. Odd
releases such as 25 are outside that range and npm warns on every install.

## ⚠ Expo Go no longer runs this app (2026-07-31)

`@react-native-google-signin/google-signin` is a **native module**, so it is not
in Expo Go's binary and the app cannot open there any more. This was an
explicit owner decision on 2026-07-31 ("full native, dev build required") taken
to get native Google sign-in on Android.

**It is NOT Credential Manager**, despite what the older notes said. The free
tier of this library exports `GoogleSignin` only; `GoogleOneTapSignIn` — the
Credential Manager API — is behind the paid Universal Sign In licence. What
ships is the deprecated `com.google.android.gms.auth.api.signin` intent flow on
`play-services-auth:21.4.0`, which launches a full-screen Play Services
activity rather than a bottom sheet. Corrected 2026-09-04 while diagnosing an
`ApiException: INTERNAL_ERROR` on the Play build.

**Testing is now a dev build**, which `eas.json` already has a profile for:

```
cd apps/mobile
npx eas-cli@latest build --profile development --platform android   # APK
npm run android                                                     # opens it
```

`npm run android` / `npm run ios` are still `expo start --<platform>` on
purpose. `expo prebuild` rewrites them to `expo run:*`, which needs a local
Android SDK / Xcode; **change them back** if you ever run a prebuild.

Three things now only exist in a real build and are invisible in any JS-only
check: the notification icon, the Android dialog theme, and edge-to-edge.

## The Android-native pass (2026-07-31)

The app was built iOS-first. This pass moved everything below the structural
line onto Android's own idioms. **Every change is either gated on
`Platform.OS === "android"` or uses a prop iOS ignores** — iOS was not to move,
and did not.

Reusable pieces, so nothing re-invents them:

- **`src/lib/press.ts`** — `ripple()` and `pressFill()`. Android gets a bounded
  ripple, iOS keeps its held-press fill, and **never both** (they stack into a
  smear). `foreground: true` is load-bearing: a background ripple is drawn
  behind the view's own fill and is invisible on every button in this app.
  A foreground ripple clips to the **Pressable's own** `borderRadius`, not its
  child's — a wrapper styled `{ flex: 1 }` around a rounded box paints a
  square ripple over it, which is why `TodayCell` carries an otherwise
  invisible radius. `pressDim()` is the third form, for a control whose fill
  is DATA and so has no resting colour to step to.

  **`ripple()` takes `neutral` (default) or `destructive`, and nothing else.**
  It used to take a tone per surface — `line`, `surface`, `down-dim` — picked
  to echo the iOS pressed state. Measured against the grounds they were drawn
  on, those are 1.00–1.81:1: **every one of the twenty-eight ripples the
  Android pass added was invisible**, for eight months, on a real
  `RippleDrawable` that was otherwise correct. A held fill survives one tonal
  step because it covers the control and the eye catches its edge; a
  translucent wash with no edge, decaying in ~300ms, does not. `ink-mute` is
  the only token clearing 3:1 on every ground here (5.48 on `bg` → 3.02 on
  `ink`), which is also why Material carries one `colorControlHighlight` per
  theme rather than one per surface. Fixed 2026-08-02; the six pairs are in
  `check:contrast` and a new surface must clear the token rather than pick
  its own.

  Two controls were missed by the Android pass entirely and shipped the iOS
  idiom bare: the **day grid** (`pressed && { opacity: 0.6 }` on both
  platforms, fixed 2026-08-01) and the **`Scale` on Proof** (no feedback at
  all — `Segmented` was derived from it, gained a ripple, and the original was
  left silent; fixed 2026-08-02, and the control itself was deleted with the
  old Proof screen on 2026-08-03). When a control is lifted from another,
  check the source got the same pass.
- **`src/lib/haptics.ts`** — `committed()` / `pickedUp()` / `nudged()`. Named by
  meaning, because the two platforms' vocabularies do not map 1:1.
  **`Haptics.impactAsync` is wrong on Android** and expo-haptics' own types say
  so — it drives the raw `Vibrator` and needs the `VIBRATE` permission.
  `performAndroidHapticsAsync` does not, which is why `app.json` now blocks
  that permission outright. Do not reintroduce `impactAsync` on an Android path.
- **`src/lib/back.ts`** — `useAndroidBack()`. Listens only while its screen is
  focused. For a screen running multiple steps inside ONE route (onboarding,
  the tutorials), and for Home's edit mode and hints. Everything else is on a
  native stack and needs nothing. **`gestureEnabled: false` does not affect the
  Android Back button** — different mechanism — which is how Back used to
  abandon onboarding mid-setup.
- **`src/lib/reduce-motion.ts`** — `useReduceMotion()`. "Remove animations" on
  Android, "Reduce Motion" on iOS. Owed on both per PRODUCT.md. Subscribes
  rather than reading once, because Android puts the toggle in quick settings.
  Rule: **the cue survives, only the movement goes.**
- **`src/components/snackbar.tsx`** — `useNotify()`. A snackbar on Android, the
  existing `Alert` on iOS. **Statements only.** The four confirmations (archive
  ×2, sign out, delete account) stay `Alert.alert` on both platforms: they ask a
  question and must block, and a snackbar can be missed.
- **`src/components/sheet.tsx`** — `<SheetHandle />`. `sheetGrabberVisible` is
  **iOS-only**, so Android sheets get no drag cue from the navigator; this draws
  one. Returns `null` on iOS.

Per-platform layout lives in the component, not the screen: `LinkRow` renders a
Material summary row on Android and a `.value1` cell with a chevron on iOS;
`Segmented` renders a connected M3 button group with a check on Android and
separated pills on iOS.

### Traps this pass hit

- **`expo install @react-native-google-signin/google-signin` adds its config
  plugin with no options**, which takes the plugin's *Firebase* branch and then
  demands `google-services.json` and `GoogleService-Info.plist`. This project
  has neither and does not use Firebase. **The plugin entry is removed from
  `app.json` deliberately** — the native module still autolinks, and the legacy
  flow needs only `webClientId` at runtime. Do not "fix" its absence.
- **`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` is the *Web* client ID, never the
  Android one.** Android's client is matched by package name + SHA-1 and is
  never named in code. Confusing the two fails with `DEVELOPER_ERROR`, which
  tells you nothing. Unset, the app falls back to the browser flow and still
  works.
- **RN's `Alert` uses `androidx.appcompat.app.AlertDialog.Builder`**
  (`AlertFragment.kt`), so the dialog theme must be written in **AppCompat**
  attributes — `android:alertDialogTheme`, `colorAccent`,
  `android:windowTitleStyle`. `materialAlertDialogTheme` and the
  `materialAlertDialog*TextStyle` attributes are read only by
  `MaterialAlertDialogBuilder`, which RN never constructs; setting them is dead
  config. `plugins/with-android-dialog-theme.js` was written the wrong way
  first and corrected by reading RN's source.
- Dialogs were **already dark** — `AppTheme` is `DayNight` and `expo-system-ui`
  forces `MODE_NIGHT_YES`. The real defect was the **accent**: dialog buttons
  drew in an unset `colorAccent`, and the only colour in the theme was a navy
  `colorPrimary` (`#023c69`) left over from the template.
- **`includeFontPadding: false` is the Android typography fix** and is on all
  four type primitives in `ui.tsx`. Android reserves extra space from the
  font's own metrics and includes it in the view height; iOS does not. The
  amount depends on the FONT, so it cannot be corrected with one padding value.
- **`selectionColor` is NOT Android-only** — iOS reads it for the caret. That
  is why `fieldTint` in `fields.ts` is wrapped in `Platform.select`; applying
  it everywhere would have repainted the iOS caret grey.
- **`check:contrast` caught three of this pass's own defects.** The sheet drag
  handle and the segmented divider were written with `line` and measured
  **1.35:1** — invisible. Both are `line-hi` now. Add a case for every new pair;
  the palette is unchanged but a token on a new ground is a new measurement.
- **`plugins/with-android-dialog-theme.js` is a third copy of the palette
  hexes** and `check:contrast` cannot see it. Move it when the palette moves.

Regenerate the notification icon with `npm run icon:notification` from the repo
root. Android reads **only the alpha channel** of a small icon and tints it, so
a source with a full-canvas alpha renders as the white square everyone knows.

## The tutorials and edit mode (2026-12-20)

- **Words, order and rules are in `packages/core/tutorial.ts`; sample days in
  `packages/core/practice.ts`.** Both are pure and tested. Changing a sentence
  or a step never means opening a component.
- **`src/app/practice.tsx` must never be able to write.** It imports no
  outbox, no Supabase and no `lib/` writer. It draws `DashboardView`,
  `HistoryView`, `ProofView`, `Takeover` and `ActivityManager` — the same
  components the tabs draw — and every write is a callback. Add a screen
  feature to the view, not to the tab, or the tutorial will not have it.
- **`src/components/spotlight.tsx` knows nothing about either caller.** It
  cannot draw over a native sheet, which is why the practice copy shows the
  day and the activity editor as in-tree panels.
- **Never read `someRef.current` inside a worklet.** A worklet copies what it
  closes over when the gesture is BUILT. `lever-buttons.tsx` did this, so a
  second drag began from the order before the first. Call a stable JS function
  with `scheduleOnRN` and read the ref in there.
- **Never reorder the rendered children during a drag.** Moving the lifted
  view among its siblings ended the gesture at the first swap. Levers render in
  a fixed order and are placed by slot.
- **A lever with no activities logs on one tap. One that has activities opens
  `log.tsx`**, which asks which was done ("just mark it up" there counts every
  activity as done), and so does any lever already lit today. A plain tap is
  queued with `keepDetail`, so it never overwrites activities recorded for the
  day on another device.

## Versions are not hand-picked

`package.json` versions are transcribed from `expo@58`'s own
`bundledNativeModules.json`. From SDK 57 on, Expo's own packages share the SDK's
major (`expo-router` `~58.1.1`, `expo-constants` `~58.0.16`); third-party ones
(`react-native-reanimated`, `react-native-gesture-handler`, …) keep their own.
Guessing produces an unresolvable peer tree.

To change a dependency: `cd apps/mobile && npx expo install --fix`, then
`npx expo install --check` and `npx expo-doctor`, both of which pass on
2026-12-21.

## SDK 58 facts

- **`Stack` comes from `expo-router/stack`.** It is the *native* stack, so
  native back buttons, native headers and the edge-swipe / predictive-back
  gesture come free — do not re-implement any of them. `Stack.Protected
  guard={…}` removes a branch from the navigation state entirely, which is the
  auth/onboarding gate.
- **expo-router 58 carries its own copy of React Navigation.** Import anything
  from it through `expo-router/react-navigation`, **never** `@react-navigation/*`.
  A separate package has separate contexts: `useHeaderHeight` from
  `@react-navigation/elements` threw "Couldn't find the header height" on the
  three settings screens that used it, because the stack provides the
  bundled copy's context. That package was removed from the dependencies.
- **`ThemeProvider` is exported again**, but not used: native chrome is themed
  through the navigator's `screenOptions`, which is what `src/app/_layout.tsx`
  does.
- **Native tabs:** `NativeTabs` from `expo-router/unstable-native-tabs`, with
  `NativeTabs.Trigger.Icon` / `.Label` / `.Badge` / `.VectorIcon` as
  sub-components (in 54 they were top-level exports). `minimizeBehavior` and
  `blurEffect` exist, so the iOS 26 glass tab bar works.
- **Tab icons are per-platform.** `Icon` takes `sf` (SF Symbol by name) for iOS.
  For Android it offers `src`, `md` (a Material Symbol by name) and `drawable`
  (a native resource). We use `src` with `VectorIcon` and `MaterialIcons` from
  `@expo/vector-icons`, the glyphs the tabs were designed with; `md` draws
  different ones.
- **`NativeTabs` `iconColor` and `labelStyle` MUST use the
  `{ default, selected }` form.** Given a flat value, they apply to the selected
  state too and **silently override `tintColor`** — the type docs say so
  outright — so the selected tab renders identically to the others. On iOS 26
  the glass selection pill hides the bug entirely; on any device without Liquid
  Glass there is then no selection indicator at all. Shipped that way in build 7
  and was reported from a device. Android additionally needs `indicatorColor`:
  its Material 3 pill defaults to a colour chosen for a light surface and is
  invisible on this palette. The four tab-bar pairs are now in
  `scripts/check-contrast.mjs` so it cannot regress quietly.
- **`Icon` takes `sf={{ default, selected }}`** for a filled-when-active symbol.
  Not used, because only `house` and `gearshape` have filled twins —
  `clock.arrow.circlepath` and `chart.xyaxis.line` do not, and two tabs changing
  shape while two stay flat reads as the other two being broken. `SFSymbol` is a
  typed union, so a wrong symbol name fails `tsc` rather than shipping a blank
  tab.
- **`@expo/ui` and `expo-glass-effect` are not used.** React Native's own
  `Switch` **is** the platform control — a real `UISwitch` / Material switch.
- **Gestures use the hook API** (`usePanGesture` and friends,
  react-native-gesture-handler 3). The `Gesture.Pan()` builder still works but
  is deprecated. Hook callbacks carry an explicit `"worklet"` directive.
- **`scheduleOnRN(fn, ...args)` from `react-native-worklets`**, not
  Reanimated's `runOnJS(fn)(...args)`, which is deprecated.
- **The lint config includes React Compiler's rules** (`reactCompiler` is on in
  `app.json`), and they are errors, not style:
  - never read or write `ref.current` during render: write it in an effect, or
    where the state it mirrors is set;
  - never `setState` synchronously in an effect: derive the value, adjust it
    during render, or set it from the async result;
  - write shared values with `.set()` and read them with `.get()` anywhere
    the compiler sees them (callbacks, gesture config), not `.value =`.
- **`runtimeVersion` is `policy: "fingerprint"`.** It was `appVersion` with the
  version unchanged, which would have sent SDK 58 JavaScript to installed SDK 54
  builds through EAS Update. A native change now always means a new runtime.
- **Edge-to-edge is always on.** `edgeToEdgeEnabled` and
  `androidNavigationBar` are gone from `app.json` because SDK 58 no longer
  reads them.
- **Sheets are navigator-presented, not hand-drawn.** A route with
  `presentation: "formSheet"` + `sheetAllowedDetents: "fitToContents"` is a real
  `UISheetPresentationController`. See `src/app/log.tsx`.
- Routes live in **`src/app/`**, not `app/`.

## This app's own rules

- **Never `logicalDate()` — always `logicalDateLocal()`.** Hermes delegates
  `Intl` to platform ICU and it varies by Android version. See HANDOFF gotchas.
- **`@four/core` is the only place a number is derived.** If you find yourself
  writing date maths or a colour ramp in this app, import it instead.
- **Metro needs no monorepo config** — Expo detects workspaces since SDK 52.
- **A stale hoisted package will silently break the bundler.** After any SDK
  change, delete `node_modules` and `package-lock.json` at the repo root and
  reinstall; a leftover `react-native` at the root gets resolved in preference
  to the workspace's own and fails with an unrelated-looking syntax error.
- **Never run `supabase` from `apps/mobile` — it belongs at the REPO ROOT.**
  `supabase/` (config, migrations, `.temp`) lives at the root. Run `db push`
  from here and the CLI finds no local migrations directory, sees zero local
  against four remote, and reports *"Remote migration versions not found in
  local migrations directory"* — then helpfully suggests
  `supabase migration repair --status reverted <every applied version>`.
  **Do not run that.** It marks applied migrations as un-applied, and the next
  push tries to re-create tables that already exist. The fix is always `cd` to
  the repo root. Happened on 2026-07-29; it also left a stray
  `apps/mobile/supabase/.temp/` linking this directory to the project, which
  had to be deleted so the next command would fail loudly instead of quietly
  repeating the same thing.
- **Never run `expo` or `eas` from the repo root — `cd apps/mobile` first.**
  Neither finds a config up there, so both invent one instead of failing:
  `expo` drops a stray root `tsconfig.json`, and `eas` writes a root `app.json`
  **and registers a brand-new empty EAS project against it**. After that every
  `eas` command run from the root silently targets the wrong project — no env
  vars, no credentials — and the errors point nowhere near the cause. Happened
  on 2026-07-29 with `eas device:create`; the stray `app.json` and the orphan
  project both had to be deleted by hand.
- Verify with `npm run typecheck` and then, from `apps/mobile`,
  `npx expo export --platform ios --platform android`. That export is the only
  proof the module graph actually resolves.

## The proof/mood/activities round (2026-08-03)

Five changes; the traps worth knowing before touching any of them.

- **`Frame` in `src/components/screen.tsx`** is `Screen` without the
  ScrollView, for the pixel wall — which is sized to the space it is given and
  must fit it exactly. It carries the identical insets, **including
  `TAB_BAR`**. `insets.bottom` alone clears the home indicator and leaves the
  content under translucent glass; that has been a real bug here four times.
- **The wall is two `<Path>` elements, not 2,500 views.** `pixelPaths` in core
  returns the geometry as SVG path data — same doctrine as the old
  `trendPath`, and the reason a wall of that size mounts instantly on an older
  phone. `react-native-svg` was already a dependency.
- **`@react-native-community/slider` is a new native module.** Fine here —
  Expo Go already could not run this app — but it means an existing dev build
  does not have it and has to be rebuilt. Version is the SDK's own pin, from
  `bundledNativeModules.json`; never hand-pick it.
- **The slider commits on `onSlidingComplete`, never `onValueChange`**, and
  carries `step={1}`. Left continuous, the platform hands back `63.42711` and
  the `int` column rejects the write with no visible cause.
- **`src/app/activities.tsx` is a `modal`, not a `SHEET`** — its height changes
  as rows are added and deleted, and `fitToContents` measures once. Same
  reasoning already recorded for `how-it-works`. The log sheet reaches it with
  `router.replace`, not `push`; see the HANDOFF gotcha.
- **`src/lib/playbook.ts` is online-only and does NOT go through the outbox.**
  The outbox exists because a missed log is a lost day; a rename that needs a
  connection costs nothing comparable. Its queue is keyed `(logged_for, lever)`
  with last-write-wins collapsing, which an activity op does not fit, and a
  queued delete flushed after a queued log would delete the row the log just
  upserted. `src/lib/levers.ts` is online-only for the same reason.
