import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { leaveScreen } from "@/lib/back";
import { LEVER_LABEL_MAX, MAX_LEVERS } from "@four/core";

import { field, fieldTint } from "@/components/fields";
import { Body, Label } from "@/components/ui";
import { SheetHandle } from "@/components/sheet";
import { createLever, renameLever } from "@/lib/levers";
import { pressFill, ripple } from "@/lib/press";
import { cachedStatus, refreshStatus } from "@/lib/use-status";
import { color, radius, size, space, TAP } from "@/theme";

/**
 * Add a lever without leaving the dashboard.
 *
 * Settings has the full manager — rename, archive, the lot — but adding is the
 * one thing people want at the moment they notice something missing, which is
 * while looking at the buttons. Sending them into Settings for it is a detour
 * away from the screen that made them think of it.
 *
 * Reads the cached status rather than fetching, for the same reason the log
 * sheet does: `fitToContents` measures the content, so anything that arrives
 * late makes the sheet resize after it has opened.
 */
export default function AddLeverSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  /**
   * With a `rename` id this is the rename sheet: same field, same limits, the
   * lever's own name in it. The key never changes, so history is untouched —
   * see `renameLever`. Reached by tapping a wobbling lever on the dashboard.
   */
  const { rename } = useLocalSearchParams<{ rename?: string }>();
  const [status] = useState(cachedStatus);
  const target = rename
    ? status?.levers.find((l) => l.id === rename)
    : undefined;
  const [label, setLabel] = useState(target?.label ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const userId = status?.state.user_id;
  const count = status?.levers.length ?? 0;

  async function add() {
    if (!userId || !label.trim() || busy) return;
    // Unchanged is a cancel, not a write.
    if (target && label.trim() === target.label) return leaveScreen(router);
    setBusy(true);
    setError(null);
    const result = target
      ? await renameLever(userId, target.id, label)
      : await createLever(userId, label);
    if (!result.ok) {
      setBusy(false);
      return setError(result.error);
    }

    // Push the new lever into the shared status BEFORE dismissing.
    //
    // A focus refresh skips a recent load, so relying on the dashboard to
    // refetch would leave a saved lever invisible until the next one. Nothing
    // here may depend on another screen deciding to reload.
    await refreshStatus().catch(() => {
      // The write succeeded; only the reload failed. Dismiss anyway rather
      // than trap someone in a sheet over a lever that already exists — the
      // dashboard's own next refresh will pick it up.
    });
    setBusy(false);
    leaveScreen(router);
  }

  return (
    <View
      style={{
        backgroundColor: color.surface,
        paddingHorizontal: space[5],
        paddingTop: space[5],
        // The home-indicator strip belongs to the sheet, so it is padded here
        // AND painted by the screen's own background.
        paddingBottom: Math.max(insets.bottom, space[5]) + space[3],
        gap: space[3],
      }}
    >
      <SheetHandle />
      <Label>{target ? "rename lever" : "add a lever"}</Label>
      <Body tone="mute" style={{ fontSize: size.xs }}>
        {target
          ? "Every day you logged it stays exactly as it is — only the name changes."
          : `One more small real thing that keeps a day up. ${MAX_LEVERS} is the maximum — you have ${count}.`}
      </Body>

      <TextInput
        {...fieldTint}
        autoFocus
        value={label}
        onChangeText={setLabel}
        onSubmitEditing={add}
        maxLength={LEVER_LABEL_MAX}
        returnKeyType="done"
        placeholder="Name it"
        placeholderTextColor={color.inkMute}
        style={[
          field,
          {
            minHeight: 56,
            borderColor: color.lineHi,
            backgroundColor: color.surfaceHi,
          },
        ]}
      />

      {error && <Body tone="degraded">{error}</Body>}

      <Pressable
        accessibilityRole="button"
        disabled={!label.trim() || busy}
        onPress={add}
        android_ripple={!label.trim() || busy ? undefined : ripple()}
        style={({ pressed }) => ({
          minHeight: TAP,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: color.lineHi,
          backgroundColor: pressFill(color.surfaceHi, color.line, pressed),
          alignItems: "center",
          justifyContent: "center",
          opacity: !label.trim() || busy ? 0.4 : 1,
        })}
      >
        <Label style={{ color: color.ink }}>
          {busy ? "…" : target ? "save" : "add"}
        </Label>
      </Pressable>
    </View>
  );
}
