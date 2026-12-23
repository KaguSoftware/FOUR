import { useRef } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { validateActivityLabel } from "@four/core";

import { ActivityManager } from "@/components/activity-manager";
import { Button } from "@/components/button";
import { DragScrollView } from "@/components/drag-scroll";
import { useNotify } from "@/components/snackbar";
import { Loading } from "@/components/states";
import { Label } from "@/components/ui";
import { leaveScreen } from "@/lib/back";
import { addAndRefresh } from "@/lib/playbook";
import { cachedStatus } from "@/lib/use-status";
import { color, space } from "@/theme";

/**
 * The activity editor, reached from the log sheet.
 *
 * **A `modal`, not a `formSheet`.** The log sheet it is opened from uses
 * `sheetAllowedDetents: "fitToContents"`, which measures its content ONCE to
 * size itself — that is why `log.tsx` reads `cachedStatus()` instead of
 * subscribing. A screen whose height changes as rows are added, renamed and
 * deleted would resize under the finger, which is the documented sheet-jolt
 * this project has already fixed twice.
 *
 * The log sheet reaches this with `router.replace`, not `push`: it read the
 * status cache once, so returning to it after an edit would show the chips it
 * was measured with rather than the ones that now exist.
 */
export default function ActivitiesModal() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // `focus` is an activity id the log sheet wants opened for editing — set when
  // Android's long-press "Rename" routes here, since `Alert.prompt` is
  // iOS-only, so the rename carries on rather than starting over.
  const { lever, focus } = useLocalSearchParams<{
    lever: string;
    focus?: string;
  }>();
  const status = cachedStatus();
  const notify = useNotify();
  // The editor's way of telling this screen what is typed but not yet added.
  const pending = useRef<(() => string) | null>(null);
  // A second press while the first is closing the screen must do nothing.
  const closing = useRef(false);

  if (!status) return <Loading />;

  const row = status.levers.find((l) => l.key === lever);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <DragScrollView
        bottom={insets.bottom}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{
          paddingHorizontal: space[5],
          paddingTop: space[6],
          paddingBottom: insets.bottom + space[8],
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Label style={{ marginBottom: space[6] }}>activities</Label>

        <ActivityManager
          userId={status.state.user_id}
          lever={String(lever)}
          leverLabel={row?.label ?? String(lever)}
          focus={focus}
          pendingRef={pending}
        />

        <View style={{ marginTop: space[10] }}>
          <Button
            title="done"
            onPress={() => {
              if (closing.current) return;

              // Whatever is typed in the add field counts, so "add" is not a
              // step you have to remember. Checked here, before anything
              // closes: text that can never be added (empty, too long) keeps
              // the screen open with the reason, rather than being lost.
              const typed = pending.current?.() ?? "";
              if (typed) {
                const check = validateActivityLabel(typed);
                if (!check.ok) return notify("Can't add that", check.reason);
              }

              // Close at once. Awaiting the add and the reload first leaves long
              // enough to press "done" a second time.
              closing.current = true;
              leaveScreen(router);

              // Then finish in the background. Nothing there depends on this
              // screen being mounted.
              void addAndRefresh(
                status.state.user_id,
                String(lever),
                typed,
                notify,
              );
            }}
          />
        </View>
      </DragScrollView>
    </View>
  );
}
