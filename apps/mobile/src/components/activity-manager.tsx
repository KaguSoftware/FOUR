import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Alert, Pressable, TextInput, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import {
  ACTIVITY_FULL_COPY,
  ACTIVITY_LABEL_MAX,
  canAddActivity,
  orderActivities,
  rankActivities,
  validateActivityLabel,
  type ActivityRow,
} from "@four/core";

import { field, fieldTint } from "./fields";
import { OrderButton } from "./order-button";
import { ReorderList } from "./reorder-list";
import { Body, Label, Rule } from "./ui";
import { useNotify } from "./snackbar";
import { setActivityOrder, useActivityOrder } from "@/lib/activity-order";
import {
  createActivity,
  deleteActivity,
  deleteAllActivities,
  loadActivities,
  renameActivity,
  restoreActivity,
  type ActivityResult,
} from "@/lib/playbook";
import { pressFill, ripple } from "@/lib/press";
import { color, radius, size, space, TAP } from "@/theme";

/** Where one lever's activities live. */
export type ActivityApi = {
  load: () => Promise<{ rows: ActivityRow[]; error: string | null }>;
  create: (label: string) => Promise<ActivityResult>;
  rename: (id: string, label: string) => Promise<ActivityResult>;
  remove: (id: string) => Promise<ActivityResult>;
  restore: (id: string) => Promise<ActivityResult>;
  /** Clear the whole lever. Omitted where there is nothing to clear for real. */
  removeAll?: () => Promise<ActivityResult>;
};

const account = (userId: string, lever: string): ActivityApi => ({
  load: () => loadActivities(userId, lever),
  create: (label) => createActivity(userId, lever, label),
  rename: (id, label) => renameActivity(userId, id, label),
  remove: (id) => deleteActivity(userId, id),
  restore: (id) => restoreActivity(userId, id),
  removeAll: () => deleteAllActivities(userId, lever),
});

/**
 * Activities for one lever — the things that have already worked.
 *
 * Logging a lever with a detail creates one; this is where they are seen,
 * renamed, removed and kept within the cap.
 *
 * The cap has two halves and they are not symmetric, which is the thing to
 * understand before changing anything here:
 *
 * - **Adding here refuses at ten.** You are looking at the list; being told it
 *   is full is an answer you can act on.
 * - **Logging never refuses.** A new detail at the cap quietly retires
 *   something unpinned and used at most once, and if nothing qualifies it
 *   creates nothing at all — the day still logs either way. Blocking a log
 *   would be the one failure this product exists to prevent.
 *
 * Lifted from `lever-manager.tsx`, including its `run()` shape and its row
 * motion. Read that file's notes before changing either.
 */
export function ActivityManager({
  userId,
  lever,
  leverLabel,
  focus,
  api,
  pendingRef,
}: {
  userId: string;
  lever: string;
  leverLabel: string;
  /**
   * An activity id to open for editing as soon as the rows arrive.
   *
   * Android's long-press "Rename" in the log sheet routes here rather than
   * prompting, because `Alert.prompt` is iOS-only. Without this the rename
   * simply stopped: you landed on a list with nothing selected and no sign
   * anything had been asked for.
   */
  focus?: string;
  /**
   * Somewhere other than the account to read and write. The tutorial passes
   * its sample rows, so this editor is taught without touching a real one.
   * Memoise it: a new value reloads the list.
   */
  api?: ActivityApi;
  /**
   * Filled with a function that returns what is typed in the "Add an
   * activity" field and has not been added yet ("" if nothing), so a screen's
   * own "done" can add it itself, and close without waiting for the write.
   */
  pendingRef?: RefObject<(() => string) | null>;
}) {
  const io = useMemo(
    () => api ?? account(userId, lever),
    [api, userId, lever],
  );
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [showRetired, setShowRetired] = useState(false);
  /**
   * Set by "cancel" so the blur it causes does not save what it just discarded.
   *
   * A ref rather than state: it is written and read inside the same event
   * sequence, and a state update would not have landed by the time blur runs.
   */
  const cancelled = useRef(false);
  // Statements go through `notify` — a snackbar on Android, an Alert on iOS.
  // The delete CONFIRMATION below stays `Alert.alert` on both, because it asks
  // a question and must block. See `snackbar.tsx`.
  const notify = useNotify();

  /**
   * Open the requested row for editing, once — and only once.
   *
   * Guarded by a ref rather than by `editing`, because doing it again after a
   * save would reopen the editor the user just closed. It runs when rows
   * land, since the label to prefill is not known before then.
   */
  const focused = useRef(false);

  /** Take a read's rows. A failed read leaves what is on screen. */
  const take = useCallback(
    (res: { rows: ActivityRow[]; error: string | null }) => {
      if (!res.error) setRows(res.rows);
      setLoaded(true);
      if (focused.current || !focus || res.error) return;
      const row = res.rows.find((r) => r.id === focus);
      if (!row) return;
      focused.current = true;
      setDraft(row.label);
      setEditing(row.id);
    },
    [focus],
  );

  const load = useCallback(async () => take(await io.load()), [io, take]);

  useEffect(() => {
    let live = true;
    io.load().then((res) => {
      if (live) take(res);
    });
    return () => {
      live = false;
    };
  }, [io, take]);

  // Read on the JS side at the moment "done" is pressed, so it always sees the
  // text as it is now rather than as it was when the screen last rendered.
  useEffect(() => {
    if (!pendingRef) return;
    pendingRef.current = () => adding.trim();
  });

  /**
   * The same stored order the log sheet lists them in, so a drag here moves the
   * chips there and the other way round. Off in the tutorial, whose rows are
   * made up and which must never write anything.
   */
  const sortable = !api;
  const order = useActivityOrder(sortable ? userId : undefined, lever);
  const active = sortable
    ? orderActivities(rows, order.mode, order.custom)
    : rankActivities(rows);
  const ids = active.map((r) => r.id);
  const arrange = (next: string[]) =>
    setActivityOrder(userId, lever, { mode: "custom", custom: next });
  const nudge = (id: string, by: number) => {
    const from = ids.indexOf(id);
    const to = from + by;
    if (from === -1 || to < 0 || to >= ids.length) return;
    const next = ids.filter((i) => i !== id);
    next.splice(to, 0, id);
    arrange(next);
  };
  const retired = rows.filter((r) => r.archived);
  const full = !canAddActivity(active.length);

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    if (busy) return;
    setBusy(true);
    const res = await fn();
    setBusy(false);
    if (!res.ok) {
      notify("Didn't save", res.error ?? "That change didn't reach the server.");
      return;
    }
    await load();
  }

  /**
   * Save the edit in progress, from whichever exit the user took.
   *
   * Reachable three ways — the keyboard's "done", the save button, and blur —
   * so it has to be idempotent: blur fires after a tap on "save" too, and
   * without the `editing` guard that would send the same rename twice.
   *
   * A no-op when nothing changed, which is the common case for blur: opening
   * an editor and tapping away should not write, and should not surface a
   * failure if the network happens to be down.
   */
  function commitRename(item: ActivityRow) {
    if (editing !== item.id) return;

    // Cancel got there first. `onPressIn` beats the field's blur, so this is
    // how "discard" stays a real discard rather than a save with extra steps.
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }

    const next = draft.trim();
    setEditing(null);
    if (next === item.label) return;

    const check = validateActivityLabel(next);
    if (!check.ok) return notify("Can't rename", check.reason);

    run(() => io.rename(item.id, next));
  }

  function confirmDelete(item: ActivityRow) {
    Alert.alert(
      `Delete "${item.label}"?`,
      // The reassurance that matters: this is a shortcut, not a record. What
      // it says is already written into every day it was used on.
      "Every day you logged it stays exactly as it is, with what you did still written on it. This only removes the shortcut.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => run(() => io.remove(item.id)),
        },
      ],
    );
  }

  function confirmDeleteAll() {
    const removeAll = io.removeAll;
    if (!removeAll) return;
    Alert.alert(
      `Delete all ${leverLabel} activities?`,
      `This removes all ${rows.length} shortcuts and keeps the lever. Every day you logged stays exactly as it is, with what you did still written on it.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete all",
          style: "destructive",
          onPress: () => run(removeAll),
        },
      ],
    );
  }

  return (
    <View>
      <Label style={{ marginBottom: space[2] }}>{leverLabel} activities</Label>
      <Body
        tone="mute"
        // xs text needs an xs line box — `Note`'s docblock records why.
        style={{
          marginBottom: space[3],
          fontSize: size.xs,
          lineHeight: size.xs * 1.5,
        }}
      >
        What has already worked, offered next time you log {leverLabel}. Adding
        one here doesn&apos;t log it.
      </Body>

      {loaded && active.length === 0 && (
        // An empty playbook is a WORKING screen, and the copy has to read that
        // way. The lever sheet always offers "just mark it up", so nothing is
        // blocked by this being empty.
        <Body tone="mute" style={{ marginBottom: space[3] }}>
          Nothing yet. Add one and it will be here next time you log{" "}
          {leverLabel}.
        </Body>
      )}

      {sortable && active.length > 1 && (
        <View style={{ marginBottom: space[1] }}>
          <OrderButton lever={lever} mode={order.mode} />
        </View>
      )}

      {/* Hold a row to move it, as on the log sheet. */}
      <ReorderList
        ids={ids}
        rowH={ROW_H}
        gap={0}
        viewportH={null}
        fades
        disabled={!sortable || active.length < 2 || editing !== null || busy}
        onCommit={arrange}
        renderRow={(id) => {
          const item = active.find((r) => r.id === id);
          if (!item) return null;
          return (
            // Its own ground, so a lifted row covers the ones it passes over.
            <View
              style={{
                height: ROW_H,
                justifyContent: "center",
                backgroundColor: color.bg,
              }}
            >
              {editing === item.id ? (
                <View style={ROW}>
                  <TextInput
                    {...fieldTint}
                    autoFocus
                    value={draft}
                    onChangeText={setDraft}
                    maxLength={ACTIVITY_LABEL_MAX}
                    onSubmitEditing={() => commitRename(item)}
                    // The keyboard's "done" used to be the ONLY way to save, so
                    // tapping anywhere else — the page, the backdrop, the keyboard
                    // dismiss — threw the edit away without a word. Reported as
                    // "you can't rename a log, it doesn't save" (2026-08-04).
                    // Committing on blur means every way OUT of the field is a
                    // save, which is what a text field that is already showing
                    // your typing implies.
                    onBlur={() => commitRename(item)}
                    returnKeyType="done"
                    style={[
                      field,
                      {
                        flex: 1,
                        borderColor: color.lineHi,
                        backgroundColor: color.surface,
                        paddingHorizontal: space[3],
                      },
                    ]}
                  />
                  {/* An explicit target, because "tap away to save" is a rule you
                      cannot see. `onPressIn` fires BEFORE the field's blur, so
                      cancel wins the race and genuinely discards. */}
                  <InlineButton label="save" onPress={() => commitRename(item)} />
                  <InlineButton
                    label="cancel"
                    onPressIn={() => {
                      cancelled.current = true;
                      setEditing(null);
                    }}
                  />
                </View>
              ) : (
                <View style={ROW}>
                  {sortable && active.length > 1 && (
                    <View
                      accessible
                      accessibilityLabel={`Move ${item.label}`}
                      accessibilityHint="Hold the row and drag to move it"
                      accessibilityActions={[
                        { name: "earlier", label: "move earlier" },
                        { name: "later", label: "move later" },
                      ]}
                      onAccessibilityAction={(e) =>
                        nudge(
                          item.id,
                          e.nativeEvent.actionName === "earlier" ? -1 : 1,
                        )
                      }
                    >
                      <MaterialIcons
                        name="drag-indicator"
                        size={18}
                        color={color.inkMute}
                      />
                    </View>
                  )}
                  <Body tone="dim" style={{ flex: 1 }} numberOfLines={1}>
                    {item.label}
                  </Body>
                  <InlineButton
                    label="rename"
                    accessibilityLabel={`Rename ${item.label}`}
                    onPress={() => {
                      setDraft(item.label);
                      setEditing(item.id);
                    }}
                  />
                  <InlineButton
                    label="delete"
                    accessibilityLabel={`Delete ${item.label}`}
                    onPress={() => confirmDelete(item)}
                  />
                </View>
              )}
              <Rule
                style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}
              />
            </View>
          );
        }}
      />

      {full ? (
        <Body
          tone="mute"
          style={{
            marginTop: space[3],
            fontSize: size.xs,
            lineHeight: size.xs * 1.5,
          }}
        >
          {ACTIVITY_FULL_COPY}
        </Body>
      ) : (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: space[2],
            marginTop: space[3],
          }}
        >
          <TextInput
            {...fieldTint}
            value={adding}
            onChangeText={setAdding}
            placeholder="Add an activity"
            placeholderTextColor={color.inkMute}
            maxLength={ACTIVITY_LABEL_MAX}
            onSubmitEditing={create}
            returnKeyType="done"
            style={[
              field,
              {
                flex: 1,
                backgroundColor: color.surface,
                paddingHorizontal: space[3],
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            disabled={!adding.trim() || busy}
            onPress={create}
            android_ripple={!adding.trim() || busy ? undefined : ripple()}
            style={({ pressed }) => ({
              minHeight: TAP,
              paddingHorizontal: space[4],
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: color.lineHi,
              backgroundColor: pressFill(color.surfaceHi, color.line, pressed),
              alignItems: "center",
              justifyContent: "center",
              opacity: !adding.trim() || busy ? 0.4 : 1,
            })}
          >
            <Label style={{ color: color.ink }}>add</Label>
          </Pressable>
        </View>
      )}

      {rows.length > 0 && io.removeAll && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Delete all ${leverLabel} activities`}
          disabled={busy}
          onPress={confirmDeleteAll}
          android_ripple={busy ? undefined : ripple("destructive")}
          style={{
            minHeight: TAP,
            marginTop: space[4],
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: color.lineHi,
          }}
        >
          <Body style={{ fontSize: size.xs, color: color.down }}>
            delete all activities
          </Body>
        </Pressable>
      )}

      {/* Retired rows: what the cap moved aside to make room. Collapsed, since
          the whole point is that they are out of the way — but reachable, so
          the eviction is recoverable rather than a silent loss. */}
      {retired.length > 0 && (
        <View style={{ marginTop: space[6] }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowRetired((s) => !s)}
            android_ripple={ripple()}
            style={{
              minHeight: TAP,
              justifyContent: "center",
              borderRadius: radius.md,
            }}
          >
            <Body tone="mute" style={{ fontSize: size.xs }}>
              {showRetired ? "hide" : "show"} {retired.length} retired
            </Body>
          </Pressable>

          {showRetired &&
            retired.map((item) => (
              <View key={item.id}>
                <View style={ROW}>
                  <Body tone="mute" style={{ flex: 1 }} numberOfLines={1}>
                    {item.label}
                  </Body>
                  <InlineButton
                    label="restore"
                    accessibilityLabel={`Restore ${item.label}`}
                    onPress={() => run(() => io.restore(item.id))}
                  />
                </View>
                <Rule />
              </View>
            ))}
        </View>
      )}
    </View>
  );

  async function create() {
    const res = await io.create(adding);
    if (!res.ok) {
      // `full` is the cap refusing, which is not a fault and gets the ceiling
      // copy rather than a save error.
      return notify(
        res.error === "full" ? "Ten is the maximum" : "Can't add that",
        res.error === "full" ? ACTIVITY_FULL_COPY : res.error,
      );
    }
    setAdding("");
    await load();
  }
}

/** Fixed, because the list places rows by slot. Holds a 48pt target. */
const ROW_H = 64;

const ROW = {
  flexDirection: "row",
  alignItems: "center",
  gap: space[2],
  paddingVertical: space[2],
} as const;

/**
 * An inline text button in a row.
 *
 * The radius is invisible — no fill, no border. It exists only so the
 * foreground ripple has an outline to clip to, or it paints a hard-edged
 * rectangle over a row that has none. See `lib/press`.
 */
function InlineButton({
  label,
  accessibilityLabel,
  onPress,
  onPressIn,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  /** For a control that must beat a neighbouring field's blur — see "cancel". */
  onPressIn?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      onPressIn={onPressIn}
      // Neutral, not destructive: this row is not red, and deleting still has
      // to get past a confirmation. The destructive ripple belongs to the rows
      // that sign you out and delete the account, where the text is `down` too.
      android_ripple={ripple()}
      style={{
        minHeight: TAP,
        justifyContent: "center",
        paddingHorizontal: space[2],
        borderRadius: radius.md,
      }}
    >
      <Body tone="mute" style={{ fontSize: size.xs }}>
        {label}
      </Body>
    </Pressable>
  );
}
