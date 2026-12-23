import { useState } from "react";
import { TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { leaveScreen } from "@/lib/back";

import { Button } from "@/components/button";
import { field, fieldTint } from "@/components/fields";
import { SheetHandle } from "@/components/sheet";
import { Body, Label, Mono } from "@/components/ui";
import { OUTAGE_NOTE_MAX, saveOutageNote } from "@/lib/outages";
import { cachedStatus, refreshStatus } from "@/lib/use-status";
import { color, size, space } from "@/theme";

/**
 * A note on an outage — "knee", "finals".
 *
 * The only thing about an outage anyone can write. Its dates and length are
 * derived from what was logged and are not editable here or anywhere, for the
 * reason `day.tsx` gives: a record you can quietly fix is not a record.
 *
 * Reads the cached status, like the other sheets: `fitToContents` measures
 * this once.
 */
export default function OutageSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { start } = useLocalSearchParams<{ start: string }>();
  const [status] = useState(cachedStatus);
  const outage = status?.outages.find((o) => o.started_on === start);

  const [note, setNote] = useState(status?.outageNotes[start] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!status || !outage) return null;
  const userId = status.state.user_id;

  // The notes did not load, so the field would open empty over a note that
  // may exist, and saving it would clear that note. Say so instead.
  if (status.outageNotesFailed) {
    return (
      <View
        style={{
          backgroundColor: color.surface,
          paddingHorizontal: space[5],
          paddingTop: space[5],
          paddingBottom: Math.max(insets.bottom, space[5]) + space[3],
          gap: space[3],
        }}
      >
        <SheetHandle />
        <Label>outage · {outage.days} d</Label>
        <Body tone="ink">
          Couldn&apos;t load this note. Try again when you have a connection.
        </Body>
      </View>
    );
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await saveOutageNote(userId, start, note);
    if (res.error) {
      setBusy(false);
      return setError("Didn't save. Try again when you have a connection.");
    }
    // Before dismissing, never after — see `add-lever.tsx`.
    await refreshStatus().catch(() => {});
    leaveScreen(router);
  }

  return (
    <View
      style={{
        backgroundColor: color.surface,
        paddingHorizontal: space[5],
        paddingTop: space[5],
        paddingBottom: Math.max(insets.bottom, space[5]) + space[3],
        gap: space[3],
      }}
    >
      <SheetHandle />
      <Label>outage · {outage.days} d</Label>
      <Mono style={{ fontSize: size.xs, color: color.inkMute }}>
        {outage.started_on} → {outage.ended_on ?? "now"}
      </Mono>

      <TextInput
        {...fieldTint}
        autoFocus
        value={note}
        onChangeText={setNote}
        onSubmitEditing={save}
        maxLength={OUTAGE_NOTE_MAX}
        returnKeyType="done"
        placeholder="what happened? optional"
        placeholderTextColor={color.inkMute}
        accessibilityLabel="Note on this outage"
        style={[
          field,
          {
            minHeight: 56,
            borderColor: color.lineHi,
            backgroundColor: color.surfaceHi,
          },
        ]}
      />

      {error && <Body tone="ink">{error}</Body>}

      <Button title="save" onPress={save} busy={busy} />
    </View>
  );
}
