import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AppState,
  RefreshControl,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Localization from "expo-localization";
import {
  applyToDay,
  CORNER_COPY,
  MILESTONE_COPY,
  moodWeek,
  orderActivities,
  splitDetail,
  type ActivityRow,
} from "@four/core";

import { TextButton } from "@/components/button";
import { DashboardView, StateLabel } from "@/components/dashboard-view";
import { HelpButton } from "@/components/help-button";
import { EditHint, Hint, useGuide, useHomeHint } from "@/components/hint";
import { MOOD_DAYS } from "@/components/mood-slider";
import { useNotify } from "@/components/snackbar";
import { Spotlight } from "@/components/spotlight";
import { Takeover } from "@/components/takeover";
import { Body } from "@/components/ui";
import { confirmArchive } from "@/lib/archive";
import { useAndroidBack } from "@/lib/back";
import { loadActivityOrder, orderStore } from "@/lib/activity-order";
import { loadGuide, pointAtCorner } from "@/lib/guide";
import { archiveLever, reorderLevers } from "@/lib/levers";
import { saveMood } from "@/lib/mood";
import { syncTimeZone, type LeverRow } from "@/lib/status";
import { useOutbox } from "@/lib/use-outbox";
import { useStatus } from "@/lib/use-status";
import { color, space } from "@/theme";

export default function StatusScreen() {
  const router = useRouter();
  const { status, loading, error, refresh } = useStatus();
  const notify = useNotify();

  /**
   * Every lever tap goes through the outbox, online or not.
   *
   * There is no separate "offline path" to get wrong: the tap is written
   * locally, the screen updates from the queue, and sending is something that
   * happens afterwards whenever it can. That is what makes a tap in a gym
   * basement indistinguishable from one on wifi — and it is only safe because
   * every write is idempotent, so a retry is an update, never a duplicate.
   */
  const { queue, write } = useOutbox(status?.state.user_id, refresh);

  // The phone derives its own logical day and never reads `timezone`, but the
  // server-side monitor does. If it drifts, the pager fires on a different day
  // than the one on screen. In an effect, not in render — a write during render
  // fires on every re-render and is not something React guarantees to run once.
  const userId = status?.state.user_id;
  const storedZone = status?.state.timezone;
  useEffect(() => {
    const deviceZone = Localization.getCalendars()[0]?.timeZone;
    if (userId && deviceZone && deviceZone !== storedZone) {
      syncTimeZone(userId, deviceZone);
    }
  }, [userId, storedZone]);

  /**
   * The mood write's state. The READING itself comes from `status.signals`.
   *
   * No separate round trip for today's row: `loadStatus` already selects every
   * signal, and the strip needs a fortnight of them anyway.
   */
  const [moodFailed, setMoodFailed] = useState(false);
  const [moodSaving, setMoodSaving] = useState(false);
  /**
   * The value this device just wrote, held until the reload catches up.
   *
   * `refresh()` is a five-query round trip; without this the bar would snap
   * back to its old height for the duration and read as the write having
   * failed. Cleared by the refresh landing, since `status.signals` then
   * carries the same number.
   */
  const [justSaved, setJustSaved] = useState<{
    date: string;
    value: number;
  } | null>(null);

  const scrollRef = useRef<ScrollViewInstance>(null);
  const takeoverScroll = useRef<ScrollViewInstance>(null);
  // `collapsable={false}` where these land — Android flattens a styleless View
  // out of the native tree, and a flattened view cannot be measured.
  const leversRef = useRef<ViewInstance>(null);
  const moodRef = useRef<ViewInstance>(null);
  const cornerRef = useRef<ViewInstance>(null);
  const playbookRef = useRef<ViewInstance>(null);

  /**
   * Edit mode, and everything that ends it.
   *
   * "done" and a tap outside are in the view. Android's Back, the app going to
   * the background, and leaving this tab are here. Opening a lever's "+" also
   * takes the focus away, and is the one departure that keeps the mode on:
   * adding to two levers in a row should not need a second hold.
   */
  const [editing, setEditing] = useState(false);
  const addingActivity = useRef(false);
  useFocusEffect(
    useCallback(() => {
      addingActivity.current = false;
      return () => {
        if (!addingActivity.current) setEditing(false);
      };
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") setEditing(false);
    });
    return () => sub.remove();
  }, []);
  useAndroidBack(
    useCallback(() => {
      // With the activity editor open on top, Back belongs to the editor.
      if (!editing || addingActivity.current) return false;
      setEditing(false);
      return true;
    }, [editing]),
  );

  // What this device has taught this user. See lib/guide.ts for why it is a
  // device record rather than a column.
  useEffect(() => {
    if (userId) loadGuide(userId);
  }, [userId]);
  const guide = useGuide(userId);

  // How each lever's activities are ordered on this device. The ticks follow it.
  useEffect(() => {
    if (userId) loadActivityOrder(userId);
  }, [userId]);
  const orders = useSyncExternalStore(orderStore.subscribe, orderStore.get);

  // NEVER over the recovery screen. Someone 3+ days down gets it whole and
  // unavoidable, and the first-open tutorial arrives once they are back up.
  const down = status?.down ?? 0;
  const inTakeover = down >= 3 && (status?.entries.length ?? 0) > 0;

  /**
   * First open on this device: the practice copy, before the real dashboard.
   *
   * On focus rather than once, because it is marked seen when it is finished
   * or skipped and not when it starts. Anything that brings someone back here
   * without either — the app being killed halfway — runs it again.
   */
  const introDue = !!status && !!guide && !guide.seen.first && !inTakeover;
  useFocusEffect(
    useCallback(() => {
      if (introDue)
        router.push({ pathname: "/practice", params: { tutorial: "first" } });
    }, [introDue, router]),
  );

  const corner = useSyncExternalStore(
    pointAtCorner.subscribe,
    pointAtCorner.get,
  );
  const { hint, close: closeHint } = useHomeHint({
    userId,
    ready: !!status && !introDue && !corner,
    down: inTakeover ? down : Math.min(down, 2),
  });

  // Held back while the introduction is on its way, so the dashboard it is
  // about to explain does not flash up first.
  if (!status || !guide || introDue) {
    return (
      <View style={{ flex: 1, backgroundColor: color.bg, padding: space[5] }}>
        {!loading && !status && <Body tone="mute">{error ?? "Signed out."}</Body>}
      </View>
    );
  }

  const {
    today,
    entries,
    levers,
    playbook,
    signals,
    todayLevers,
    lastRun,
    liveMilestone,
    slammed,
    state,
  } = status;

  /**
   * The fortnight the mood chart draws, with this device's unlanded write laid
   * on top.
   *
   * Same shape as `shownAsLogged` below: the server list is the base, and a
   * local value only overrides the one day it is for.
   *
   * The length is stated here rather than left to `moodWeek`'s default, because
   * it is a layout decision — the chart is sized from it — and a component
   * reading a different number of days than it draws bars for is a silent bug.
   */
  const week = moodWeek(signals, today, MOOD_DAYS).map((d) =>
    justSaved && justSaved.date === d.date
      ? { ...d, value: justSaved.value }
      : d,
  );

  // The server's view with the queue laid on top. `applyToDay` is in core and
  // tested: the server list is the base and the queue only overrides the levers
  // it mentions, so one logged on another device still shows.
  const shownAsLogged = applyToDay(todayLevers, queue, today);

  // The grid reads entries, not the lever list, so it needs the same treatment
  // or the cell stays dark while the button says done — which reads as the tap
  // half-working.
  const shownEntries = [
    ...entries.filter(
      (e) => !(e.logged_for === today && !shownAsLogged.includes(e.lever)),
    ),
    ...shownAsLogged
      .filter((lever) => !todayLevers.includes(lever))
      .map((lever) => ({ logged_for: today, lever, detail: null })),
  ];


  /**
   * A lever with no activities logs on one tap. One with activities opens the
   * sheet to ask which was done, and so does a lever already lit, where what
   * you did can be added and the day taken back.
   */
  const activitiesOf = (leverKey: string) => {
    const order = orders?.orders[leverKey];
    return orderActivities(
      playbook.filter((p) => p.lever === leverKey) as ActivityRow[],
      order?.mode,
      order?.custom,
    );
  };

  /**
   * One flag per activity, per lever: was it done today. Read from the queue
   * first, as the sheet does, so a pick that has not been sent yet still shows.
   * Every activity, because the sheet lists every one.
   */
  const marks = Object.fromEntries(
    levers.map((l) => {
      const queued = queue.find((q) => q.logged_for === today && q.lever === l.key);
      const detail = queued
        ? queued.op === "log"
          ? queued.detail
          : null
        : (entries.find((e) => e.logged_for === today && e.lever === l.key)
            ?.detail ?? null);
      const did = splitDetail(detail).map((s) => s.toLowerCase());
      return [
        l.key,
        activitiesOf(l.key).map((a) => did.includes(a.label.toLowerCase())),
      ];
    }),
  );

  const press = (lever: LeverRow) => {
    // A lever with activities asks which one (or just marks it up); one
    // without logs on the tap, as before.
    if (shownAsLogged.includes(lever.key) || activitiesOf(lever.key).length > 0) {
      router.push({
        pathname: "/log",
        params: { lever: lever.key },
      });
      return;
    }
    // A plain tap: whatever the day already records stays.
    write(lever.key, "log", null, { keepDetail: true });
    if (hint === "outage") closeHint();
  };

  // Down 3+ days: the dashboard is REPLACED, not annotated. A system with no
  // history has never been down, so a first run gets the normal empty state
  // rather than the outage screen.
  if (inTakeover) {
    return (
      <View style={{ flex: 1 }}>
        <Takeover
          down={down}
          levers={levers}
          playbook={playbook}
          todayLevers={shownAsLogged}
          lastRun={lastRun}
          lastDetail={lastDetail(entries)}
          busy={false}
          refs={{ actions: playbookRef }}
          scrollRef={takeoverScroll}
          scrollEnabled={hint === null}
          onHowItWorks={() =>
            router.push({
              pathname: "/practice",
              params: { tutorial: "restarting" },
            })
          }
          onLog={(lever, detail) => {
            write(lever, "log", detail, { keepDetail: detail === null });
            if (hint) closeHint();
          }}
        />
        {hint === "recovery" && (
          <Hint
            id="recovery"
            target={playbookRef}
            scrollRef={takeoverScroll}
            onClose={closeHint}
          />
        )}
      </View>
    );
  }

  return (
    // A plain wrapper so the spotlight can sit as a SIBLING of the screen —
    // above its content and above its absolute status-bar scrim, which a child
    // of the ScrollView could not be.
    <View style={{ flex: 1 }}>
      <DashboardView
        status={status}
        entries={shownEntries}
        todayLevers={shownAsLogged}
        week={week}
        notice={liveMilestone && MILESTONE_COPY[liveMilestone]}
        firstRun={entries.length === 0}
        slammed={slammed}
        scrollRef={scrollRef}
        scrollEnabled={hint === null && !corner}
        refs={{ levers: leversRef, mood: moodRef }}
        headerRight={
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space[3],
            }}
          >
            <View
              ref={cornerRef}
              collapsable={false}
              style={{ flexDirection: "row", alignItems: "center" }}
            >
              {/* Padded back out: `TextButton` cancels its own side padding,
                  for sitting flush under a full-width control. */}
              <View style={{ marginHorizontal: space[3] }}>
                <TextButton
                  title="full tutorial"
                  onPress={() => router.push("/practice")}
                />
              </View>
              <HelpButton
                label="Short topics: how four works"
                onPress={() => router.push("/topics")}
              />
            </View>
            <StateLabel down={down} />
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={refresh}
            // `tintColor` is the iOS spinner and is IGNORED on Android, which
            // draws a Material circular indicator on its own opaque disc — both
            // from the platform default, which on this palette is a blue arc on
            // a white circle over a near-black screen. `colors` and
            // `progressBackgroundColor` are the Android half, and iOS ignores
            // them in turn.
            tintColor={color.inkMute}
            colors={[color.ink]}
            progressBackgroundColor={color.surface}
          />
        }
        editing={editing}
        onEditingChange={setEditing}
        onLever={press}
        marks={marks}
        // A tap on a wobbling lever renames it. Edit mode stays on, like the
        // "+": the sheet taking the focus must not end it.
        onRename={(lever) => {
          addingActivity.current = true;
          if (hint === "edit") closeHint();
          router.push({ pathname: "/add-lever", params: { rename: lever.id } });
        }}
        // Adding is offered here because this is the screen where you notice a
        // lever is missing. Settings keeps the full manager.
        onAdd={() => router.push("/add-lever")}
        onAddActivity={(lever) => {
          addingActivity.current = true;
          if (hint === "edit") closeHint();
          router.push({
            pathname: "/activities",
            params: { lever: lever.key },
          });
        }}
        // Both of these already moved on screen — the grid reorders under your
        // finger, and the archived button leaves the moment you drop it. These
        // only make it stick, and say so if it didn't.
        onReorder={async (ids) => {
          if (hint === "edit") closeHint();
          const res = await reorderLevers(ids);
          if (!res.ok) notify("Didn't save", res.error);
          await refresh();
        }}
        onArchive={(lever) => {
          if (hint === "edit") closeHint();
          confirmArchive(
            lever.label,
            async () => {
              const res = await archiveLever(state.user_id, lever.id);
              if (!res.ok) notify("Didn't archive", res.error);
              await refresh();
            },
            refresh,
          );
        }}
        onDay={(date) => router.push({ pathname: "/day", params: { date } })}
        moodSaving={moodSaving}
        moodFailed={moodFailed}
        onMood={async (next) => {
          if (hint === "mood") closeHint();
          setMoodFailed(false);
          setMoodSaving(true);
          // Optimistic: the bar is already where the finger left it, and
          // snapping it back while the write lands would read as a failure.
          setJustSaved({ date: today, value: next });
          const { error } = await saveMood(state.user_id, today, next);
          setMoodSaving(false);
          // Reported, not swallowed: a write must never claim a success it did
          // not get.
          if (error) {
            // Drop the optimistic value so the strip tells the truth about
            // what is actually stored, and the next drag is a real retry.
            setJustSaved(null);
            return setMoodFailed(true);
          }
          await refresh();
          setJustSaved(null);
        }}
      />

      {corner && (
        <Spotlight
          stepKey="corner"
          target={cornerRef}
          text={CORNER_COPY}
          live
          onNext={() => pointAtCorner.set(false)}
          nextLabel="ok"
          say="tap ok to continue"
        />
      )}
      {hint === "edit" && (
        <EditHint
          target={leversRef}
          scrollRef={scrollRef}
          editing={editing}
          levers={levers.length}
          onClose={closeHint}
        />
      )}
      {(hint === "mood" || hint === "outage") && (
        <Hint
          id={hint}
          target={hint === "mood" ? moodRef : leversRef}
          scrollRef={scrollRef}
          onClose={closeHint}
        />
      )}
    </View>
  );
}

function lastDetail(entries: { detail: string | null }[]): string | null {
  return [...entries].reverse().find((e) => e.detail)?.detail ?? null;
}
