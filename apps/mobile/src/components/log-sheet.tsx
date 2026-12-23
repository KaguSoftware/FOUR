import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { leaveScreen } from "@/lib/back";
import {
  ACTIVITY_FULL_COPY,
  ACTIVITY_LABEL_MAX,
  appendDetail,
  canAddActivity,
  orderActivities,
  splitDetail,
  type ActivityRow,
} from "@four/core";
import { field, fieldTint } from "@/components/fields";
import { OrderButton } from "@/components/order-button";
import { ReorderList } from "@/components/reorder-list";
import { useNotify } from "@/components/snackbar";
import { Body, Label } from "@/components/ui";
import { SheetHandle } from "@/components/sheet";
import { setActivityOrder, useActivityOrder } from "@/lib/activity-order";
import { committed } from "@/lib/haptics";
import { pressFill, pressFillFlat, ripple } from "@/lib/press";
import { addAndRefresh } from "@/lib/playbook";
import { cachedStatus } from "@/lib/use-status";
import { outboxStore, queueWrite } from "@/lib/outbox";
import { color, radius, size, space, TAP } from "@/theme";

/**
 * The optional half of one tap.
 *
 * A lever with no activities logs on one tap and never comes here. This opens
 * for a lever that has activities, to ask which was done, and for any lever
 * already logged today: what is recorded, the option to say what you did, and
 * the option to take the day back. Every route out of it, swiping it down
 * included, leaves the day as it was.
 *
 * **It is also where a logged lever is un-logged**, so the lever is the only
 * thing you ever press, and what you can do with it lives behind it.
 *
 * Ranked by what has actually worked, so restarting is reopening a file rather
 * than reinventing anything. An empty playbook is a working screen: the button
 * at the bottom needs no history at all.
 */
export function LogSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { lever } = useLocalSearchParams<{ lever: string }>();
  /**
   * Read once from the cache, deliberately NOT `useStatus()`.
   *
   * iOS measures this sheet's content to size it (`fitToContents`). Fetching
   * here meant mounting nearly empty, being measured at that height, then
   * filling and resizing — a jolt on every open. The dashboard that launched
   * this sheet already loaded everything it needs, so re-fetching bought
   * nothing but the jump.
   */
  const [status] = useState(cachedStatus);
  const [custom, setCustom] = useState("");
  const [typing, setTyping] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const notify = useNotify();
  const leverRow = status?.levers.find((l) => l.key === lever);
  const label = leverRow?.label ?? lever;
  /**
   * All of them, up to ten, in the order this person keeps them in: the order
   * they were added, then whatever they have dragged (hold a chip), or one of
   * the sorts behind the "order" control. The lever's ticks on the
   * dashboard read the same order, so tick N is always chip N.
   *
   * Past four the list becomes a window three and a half chips tall that
   * scrolls, so the sheet stays short of the screen and the buttons under it
   * never need scrolling to.
   */
  const orderUser = status?.state.user_id;
  const order = useActivityOrder(orderUser, String(lever));
  const items = orderActivities(
    (status?.playbook ?? []).filter((p) => p.lever === lever) as ActivityRow[],
    order.mode,
    order.custom,
  );

  /**
   * Open the editor, REPLACING this sheet rather than pushing over it.
   *
   * This screen read `cachedStatus()` once so it could be measured once.
   * Coming back to it after an edit would therefore show the chips it was
   * measured with, not the ones that now exist.
   *
   * `focus` opens that screen with one row already in edit mode — see below.
   */
  function manage(focus?: string) {
    if (chosen !== null) return;
    router.replace({
      pathname: "/activities",
      params: focus ? { lever, focus } : { lever },
    });
  }

  /**
   * What is already recorded for today, if anything.
   *
   * The queue wins over the server: an unsent tap is still a tap, and the
   * dashboard is already showing it as logged. Reading the store rather than
   * subscribing keeps the sheet a single measured height.
   */
  const today = status?.today;
  const queued = outboxStore
    .get()
    .find((q) => q.logged_for === today && q.lever === lever);
  const serverEntry = status?.entries.find(
    (e) => e.logged_for === today && e.lever === lever,
  );
  const logged = queued ? queued.op === "log" : !!serverEntry;
  const detail = queued ? queued.detail : (serverEntry?.detail ?? null);

  function commit(next: string | null) {
    // One pick per sheet: the second tap is always an accident.
    if (chosen !== null || !status) return;
    setChosen(next ?? "");
    committed();
    leaveScreen(router);
    // Adding to a day that is already logged APPENDS rather than replacing.
    // One entry per lever per day is a schema rule, not a product one — doing
    // the thing twice is still one day up, and the record of what you did
    // should not lose the first half.
    queueWrite(
      status.state.user_id,
      lever,
      "log",
      logged ? appendDetail(detail, next) : next,
      // "Mark it up" on a lever this phone shows as not logged: it may be
      // logged elsewhere, with activities this sheet never saw.
      { keepDetail: !logged && next === null },
    );
  }

  /**
   * Add what was typed as an activity. It is NOT logged: the day is left exactly
   * as it was, and doing the new activity is its own tap on its chip.
   *
   * Naming an activity for later must not also mark it done today. An empty
   * field just closes the field.
   *
   * Closes the sheet, like "done" in the editor: the sheet is measured once and
   * could not grow a chip for it.
   */
  function add() {
    if (chosen !== null || !status) return;
    const typed = custom.trim();
    if (!typed) return setTyping(false);
    setChosen("");
    leaveScreen(router);
    void addAndRefresh(status.state.user_id, String(lever), typed, notify);
  }

  const doneNow = splitDetail(logged ? detail : null).map((d) =>
    d.toLowerCase(),
  );
  const allDone =
    items.length > 0 &&
    items.every((i) => doneNow.includes(i.label.toLowerCase()));

  /**
   * Take one activity back off today. The lever stays logged — the day is still
   * up — and "remove today's …" below is the way to take the whole day back.
   */
  function unlog(activity: string) {
    if (chosen !== null || !status) return;
    setChosen("");
    committed();
    leaveScreen(router);
    queueWrite(
      status.state.user_id,
      lever,
      "log",
      splitDetail(detail)
        .filter((d) => d.toLowerCase() !== activity.toLowerCase())
        .reduce<string | null>((acc, d) => appendDetail(acc, d), null),
    );
  }

  /** Every activity this lever has, as done — or the plain mark-up with none. */
  function markAll() {
    if (items.length === 0) return commit(null);
    if (chosen !== null || !status) return;
    setChosen("");
    committed();
    leaveScreen(router);
    queueWrite(
      status.state.user_id,
      lever,
      "log",
      items.reduce<string | null>(
        (acc, i) => appendDetail(acc, i.label),
        logged ? detail : null,
      ),
    );
  }

  function remove() {
    if (chosen !== null || !status) return;
    setChosen("");
    committed();
    leaveScreen(router);
    queueWrite(status.state.user_id, lever, "undo", null);
  }

  const pad = {
    backgroundColor: color.surface,
    paddingHorizontal: space[5],
    paddingTop: space[5],
    // The strip behind the home indicator belongs to the sheet. Padding it
    // here keeps the last button clear of the indicator; the screen's own
    // contentStyle is what actually paints it.
    paddingBottom: Math.max(insets.bottom, space[4]) + space[3],
    gap: space[2],
  };

  const body = (
    <>
      <SheetHandle />
      <View
        style={{
          flexDirection: "row",
          alignItems: "baseline",
          justifyContent: "space-between",
          marginBottom: space[1],
        }}
      >
        <Label>{label}</Label>
        {logged && <Label style={{ color: color.inkDim }}>logged today</Label>}
      </View>

      {/* What is already on the record. Shown before the options, so "add
          another" is obviously an addition rather than a replacement.

          Split into one line per thing done, for the same reason the day sheet
          is: `treadmill · walk` reads as one oddly-named activity rather than
          the two it is. `splitDetail` is the same function the outbox uses to
          fill the actions table, so this cannot drift from what was stored. */}
      {/* Only what the chips below do not already show. Each done activity
          has its own ✓ chip, so listing it here as well doubled every row and,
          at ten activities, made the sheet taller than the screen. */}
      {logged &&
        splitDetail(detail)
          .filter(
            (action) =>
              !items.some(
                (i) => i.label.toLowerCase() === action.toLowerCase(),
              ),
          )
          .slice(0, 3)
          .map((action, i) => (
            <Body
              key={i}
              tone="dim"
              numberOfLines={2}
              style={{ marginBottom: space[1] }}
            >
              {action}
            </Body>
          ))}

      {items.length > 0 && logged && (
        <Label style={{ color: color.inkMute, marginBottom: space[1] }}>
          {detail ? "add what else you did" : "add what you did"}
        </Label>
      )}

      {items.length > 1 && (
        <OrderButton
          lever={String(lever)}
          mode={order.mode}
          disabled={chosen !== null}
        />
      )}

      {/* Hold a chip to move it. Rows are a fixed height so the list can place
          them by slot; with more than four it is a window onto them, three and
          a half chips tall, and scrolls. */}
      <ReorderList
        ids={items.map((i) => i.id)}
        rowH={CHIP}
        gap={space[2]}
        viewportH={items.length > 4 ? LIST_H : null}
        disabled={chosen !== null}
        onCommit={(ids) => {
          if (!orderUser) return;
          setActivityOrder(orderUser, String(lever), {
            mode: "custom",
            custom: ids,
          });
        }}
        renderRow={(id) => {
          const item = items.find((i) => i.id === id);
          if (!item) return null;
          // Already on today's record: dark, with a lit tick, like a lever
          // that is done.
          const did = splitDetail(logged ? detail : null).some(
            (d) => d.toLowerCase() === item.label.toLowerCase(),
          );
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: did }}
              accessibilityLabel={
                did ? `${item.label}, done today. Tap to undo` : item.label
              }
              accessibilityHint="Hold and drag to move it"
              disabled={chosen !== null}
              // Pressing one that is done takes it back, for a mis-tap.
              onPress={() => (did ? unlog(item.label) : commit(item.label))}
              android_ripple={chosen !== null ? undefined : ripple()}
              style={({ pressed }) => ({
                height: CHIP,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: chosen === item.label ? color.lineHi : color.line,
                backgroundColor: did
                  ? color.surface
                  : pressFill(color.surfaceHi, color.line, pressed),
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: space[4],
              })}
            >
              <Body
                tone={did ? "mute" : "ink"}
                style={{ flex: 1 }}
                numberOfLines={1}
              >
                {item.label}
              </Body>
              {did && (
                <Body tone="ink" style={{ marginLeft: space[2] }}>
                  ✓
                </Body>
              )}
            </Pressable>
          );
        }}
      />

      {/* Adds an activity; never logs one. See `add`. */}
      {!canAddActivity(items.length) ? (
        <Body tone="mute" style={{ fontSize: size.xs }}>
          {ACTIVITY_FULL_COPY}
        </Body>
      ) : typing ? (
        <View style={{ flexDirection: "row", gap: space[2] }}>
          <TextInput
            {...fieldTint}
            autoFocus
            value={custom}
            onChangeText={setCustom}
            placeholder="name the activity"
            placeholderTextColor={color.inkMute}
            maxLength={ACTIVITY_LABEL_MAX}
            onSubmitEditing={add}
            returnKeyType="done"
            style={[
              field,
              { flex: 1, minHeight: 56, backgroundColor: color.surfaceHi },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            onPress={add}
            android_ripple={ripple()}
            style={{
              minHeight: 56,
              paddingHorizontal: space[4],
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: color.lineHi,
              backgroundColor: color.surfaceHi,
              justifyContent: "center",
            }}
          >
            <Body tone="ink">add</Body>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => setTyping(true)}
          android_ripple={ripple()}
          style={{
            minHeight: 56,
            borderRadius: radius.md,
            borderWidth: 1,
            borderStyle: "dashed",
            borderColor: color.line,
            justifyContent: "center",
            paddingHorizontal: space[4],
          }}
        >
          <Body tone="mute">add an activity</Body>
        </Pressable>
      )}

      {/* Always present, so it is part of the single measurement this sheet
          gets. The long-press on a chip covers the common fix; this is the way
          in when there is nothing on screen to long-press. */}
      <Pressable
        accessibilityRole="button"
        disabled={chosen !== null}
        // Wrapped, not passed directly: `manage` takes an optional id, and a
        // bare reference would hand it the press event as one.
        onPress={() => manage()}
        android_ripple={chosen !== null ? undefined : ripple()}
        style={quiet}
      >
        <Body tone="mute" style={{ fontSize: size.xs }}>
          manage activities
        </Body>
      </Pressable>

      {/* The floor when nothing is logged yet; the way back when something is.
          Exactly one of these is ever offered, so the sheet never asks you to
          read two similar buttons and pick. */}
      {/* Marks the whole lever up in one press: every activity it has counts as
          done, so someone who did them all and is logging late does not press
          them one by one. With no activities it is the plain mark-up. Hidden
          once everything is already done — there is nothing left to mark. */}
      {!(logged && allDone) && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={
            items.length > 0 ? "Counts every activity as done" : undefined
          }
          disabled={chosen !== null}
          onPress={markAll}
          android_ripple={chosen !== null ? undefined : ripple()}
          style={[quiet, { marginTop: space[1] }]}
        >
          <Body tone="mute" style={{ fontSize: size.xs }}>
            just mark it up
          </Body>
        </Pressable>
      )}

      {logged && (
        <Pressable
          accessibilityRole="button"
          disabled={chosen !== null}
          onPress={remove}
          android_ripple={chosen !== null ? undefined : ripple("destructive")}
          style={({ pressed }) => [
            quiet,
            {
              marginTop: space[1],
              backgroundColor: pressFillFlat(color.downDim, pressed),
            },
          ]}
        >
          <Body style={{ fontSize: size.xs, color: color.down }}>
            remove today&apos;s {label}
          </Body>
        </Pressable>
      )}
    </>
  );

  return <View style={pad}>{body}</View>;
}

/** Three chips and half of the fourth, so it is clear there are more. */
const LIST_H = 3 * (56 + space[2]) + 28;

const CHIP = 56;

const quiet = {
  minHeight: TAP,
  alignItems: "center" as const,
  justifyContent: "center" as const,
  borderRadius: radius.md,
  borderWidth: 1,
  borderColor: color.lineHi,
};
