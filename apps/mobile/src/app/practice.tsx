import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import Animated, { FadeInUp, SlideInDown } from "react-native-reanimated";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import Slider from "@react-native-community/slider";
import {
  asTutorialId,
  backRun,
  canAddActivity,
  moodWeek,
  nextRun,
  normalizeActivityLabel,
  playMonth,
  PRACTICE_BANNER,
  PRACTICE_LABELS,
  PRACTICE_MONTH_DAYS,
  PRACTICE_WORD,
  practiceArchive,
  practiceCell,
  practiceLog,
  practiceLogged,
  practiceMissedDay,
  practiceMood,
  practiceReorder,
  SKIPPED_COPY,
  startRun,
  stepCounter,
  stepText,
  tutorialSteps,
  validateActivityLabel,
  type Practice,
  type PracticeAnchor,
  type PracticeEvent,
  type Run,
} from "@four/core";

import { ActivityManager, type ActivityApi } from "@/components/activity-manager";
import { AlertSpecimen } from "@/components/alert-specimen";
import { Button, TextButton } from "@/components/button";
import { DashboardView, StateLabel } from "@/components/dashboard-view";
import { DayDetailView } from "@/components/day-detail";
import { HistoryView } from "@/components/history-view";
import { MOOD_DAYS } from "@/components/mood-slider";
import { ProofView } from "@/components/proof-view";
import { useQuietNotice } from "@/components/snackbar";
import { Spotlight } from "@/components/spotlight";
import { Takeover } from "@/components/takeover";
import { Body, Label, Mono } from "@/components/ui";
import { confirmArchive } from "@/lib/archive";
import { useAndroidBack } from "@/lib/back";
import { markSeen, pointAtCorner } from "@/lib/guide";
import { nudged } from "@/lib/haptics";
import { useReduceMotion } from "@/lib/reduce-motion";
import { deriveStatus, today } from "@/lib/status";
import { color, radius, size, space, TAP } from "@/theme";

/**
 * The practice copy: the real screens, on made-up days, with a spotlight.
 *
 * Every tutorial runs here — the three beats of the first open, the eight
 * parts of the full one, and the short topics behind "?" — because the only
 * difference between them is a list of steps, and those are data in
 * `@four/core/tutorial`.
 *
 * **Nothing in this file can write anywhere.** The state is one `Practice`
 * value held by this component. It does not import the outbox, Supabase, or
 * any of the `lib/` writers, and the views it draws take their writes as
 * callbacks. Leaving the route is what discards it. The single thing recorded
 * is that the tutorial was finished or skipped.
 *
 * The day sheet and the activity editor are native routes in the app and
 * panels here, for one reason: the spotlight cannot draw over a native sheet.
 * Both show the same component the route does.
 */

/** One day of the month, in ms. Thirty of them is a three-second month. */
const DAY_MS = 100;
/** Room kept under the wall for the card, so neither covers the other. */
const WALL_FOOT = 96;

export default function PracticeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const quiet = useQuietNotice();
  const { tutorial } = useLocalSearchParams<{ tutorial?: string }>();
  const id = asTutorialId(tutorial);
  const steps = tutorialSteps(id);

  /**
   * The run, in a ref as well as in state.
   *
   * An action changes the sample and may finish the step in one event, so the
   * second half needs the value the first half just produced, which a state
   * setter does not hand back.
   */
  const [run, setRun] = useState<Run>(() => startRun(steps, today(), reduce));
  const latest = useRef(run);
  const commit = useCallback((next: Run) => {
    latest.current = next;
    setRun(next);
  }, []);
  const set = useCallback(
    (change: (p: Practice) => Practice) =>
      commit({ ...latest.current, state: change(latest.current.state) }),
    [commit],
  );

  const { index, state } = run;
  const step = steps[index];
  const last = index === steps.length - 1;

  // --- moving through ------------------------------------------------------

  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPending = useCallback(() => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
  }, []);
  useEffect(() => cancelPending, [cancelPending]);

  const left = useRef(false);
  const leave = useCallback(
    (finished: boolean) => {
      if (left.current) return;
      left.current = true;
      cancelPending();
      if (id === "first" || id === "full") {
        markSeen(id);
        if (!finished) quiet(SKIPPED_COPY);
        else if (id === "first") pointAtCorner.set(true);
      }
      if (router.canGoBack()) router.back();
      else router.replace("/");
    },
    [id, quiet, router, cancelPending],
  );

  const next = useCallback(() => {
    cancelPending();
    const after = nextRun(steps, latest.current, reduce);
    if (!after) return leave(true);
    nudged();
    commit(after);
  }, [steps, reduce, leave, commit, cancelPending]);

  const back = useCallback(() => {
    cancelPending();
    nudged();
    commit(backRun(latest.current));
  }, [commit, cancelPending]);

  /**
   * The user did something. Change the sample, then move on if that was what
   * the step asked for. Doing anything else is fine and leads nowhere.
   */
  const act = useCallback(
    (on: PracticeEvent, change: (p: Practice) => Practice = (p) => p) => {
      set(change);
      const now = latest.current;
      const want = steps[now.index].act;
      if (want?.on !== on || pending.current) return;
      if (want.when && !want.when(now.state)) return;
      if (want.after) pending.current = setTimeout(next, want.after);
      else next();
    },
    [set, steps, next],
  );

  const closeDay = useCallback(
    () => act("dayClosed", (p) => ({ ...p, openDay: null })),
    [act],
  );
  const closeActivities = useCallback(
    () => act("activities", (p) => ({ ...p, adding: null })),
    [act],
  );

  useAndroidBack(
    useCallback(() => {
      const now = latest.current;
      if (now.state.adding) closeActivities();
      else if (now.state.openDay && steps[now.index].anchor !== "day")
        closeDay();
      else if (now.index > 0) back();
      else leave(false);
      return true;
    }, [steps, back, leave, closeDay, closeActivities]),
  );

  // --- the month playing ---------------------------------------------------

  useEffect(() => {
    if (!state.playing) return;
    if (reduce) {
      set((p) => playMonth(p, true));
      return;
    }
    const tick = setInterval(
      () =>
        set((p) =>
          p.wallDay >= PRACTICE_MONTH_DAYS
            ? { ...p, playing: false }
            : { ...p, wallDay: p.wallDay + 1 },
        ),
      DAY_MS,
    );
    return () => clearInterval(tick);
  }, [state.playing, reduce, set]);

  /** One day further, on top of the ticking. The month keeps playing. */
  const skipDay = useCallback(
    () =>
      set((p) =>
        !p.playing
          ? p
          : p.wallDay >= PRACTICE_MONTH_DAYS - 1
            ? { ...p, wallDay: PRACTICE_MONTH_DAYS, playing: false }
            : { ...p, wallDay: p.wallDay + 1 },
      ),
    [set],
  );

  // --- what the spotlight can point at -------------------------------------

  const homeScroll = useRef<ScrollViewInstance>(null);
  const takeoverScroll = useRef<ScrollViewInstance>(null);
  const historyScroll = useRef<ScrollViewInstance>(null);

  const hero = useRef<ViewInstance>(null);
  const levers = useRef<ViewInstance>(null);
  const badge = useRef<ViewInstance>(null);
  const grid = useRef<ViewInstance>(null);
  const todayCell = useRef<ViewInstance>(null);
  const missedCell = useRef<ViewInstance>(null);
  const slider = useRef<ViewInstance>(null);
  const bars = useRef<ViewInstance>(null);
  const months = useRef<ViewInstance>(null);
  const day = useRef<ViewInstance>(null);
  const wall = useRef<ViewInstance>(null);
  const scrub = useRef<ViewInstance>(null);
  const alert = useRef<ViewInstance>(null);
  const takeover = useRef<ViewInstance>(null);
  const takeoverLevers = useRef<ViewInstance>(null);
  const anchors: Record<PracticeAnchor, RefObject<ViewInstance | null>> = {
    hero,
    levers,
    badge,
    grid,
    today: todayCell,
    missed: missedCell,
    slider,
    bars,
    months,
    day,
    wall,
    scrub,
    alert,
    takeover,
    takeoverLevers,
  };

  const cellRefs = useMemo(
    () =>
      new Map([
        [practiceMissedDay(state.origin), missedCell],
        [state.today, todayCell],
      ]),
    [state.origin, state.today],
  );

  // A new `levers` array tells `LeverButtons` the server has answered, so this
  // must not produce one every time something unrelated changes.
  const status = useMemo(
    () =>
      deriveStatus({
        today: state.today,
        entries: state.entries,
        levers: state.levers,
        playbook: state.playbook,
        signals: state.signals,
        actions: state.actions,
        outageNotes: state.outageNotes,
      }),
    [
      state.today,
      state.entries,
      state.levers,
      state.playbook,
      state.signals,
      state.actions,
      state.outageNotes,
    ],
  );
  const logged = practiceLogged(state);
  const down = status.down >= 3;

  const [dragging, setDragging] = useState(false);

  const scrollRef =
    state.screen === "history"
      ? historyScroll
      : state.screen === "home"
        ? down
          ? takeoverScroll
          : homeScroll
        : undefined;

  // --- the card ------------------------------------------------------------

  const doing = !!step.act;
  const playing = state.playing;
  const wallStep = step.anchor === "wall" || step.anchor === "scrub";
  // Under reduce-motion there was nothing to watch, so nothing to watch again.
  const replays = !!step.plays && !playing && !reduce;

  const nextLabel = step.next ?? (last && id !== "first" ? "done" : "next");

  // An open panel is the thing to look at, and it is not what the card is
  // about — except the day in part 6, which the card points at.
  const covered =
    state.adding !== null || (state.openDay !== null && step.anchor !== "day");

  const card = !covered && (
    <Spotlight
      stepKey={step.id}
      target={step.anchor ? anchors[step.anchor] : null}
      scrollRef={scrollRef}
      measureKey={`${state.editing}-${dragging}-${status.levers.length}`}
      text={stepText(step, state)}
      extra={
        step.show === "cell" ? (
          <SampleCell fill={practiceCell(state)} lit={logged.length} />
        ) : wallStep ? (
          <Mono style={styles.day}>
            day {state.wallDay} / {PRACTICE_MONTH_DAYS}
          </Mono>
        ) : undefined
      }
      cue={step.act?.cue}
      // Once the month has played, the slider is the user's: leave the hole
      // uncovered so the first touch on it lands.
      live={step.anchor === "scrub" && !playing}
      counter={stepCounter(steps, index)}
      onNext={doing || playing ? undefined : next}
      // While the month plays, a tap on the screen jumps one day ahead and
      // leaves it playing. Not when idle: there it keeps its default of
      // moving to the next step.
      onScrim={playing ? skipDay : undefined}
      nextLabel={nextLabel}
      onSkip={
        doing || playing
          ? next
          : replays
            ? () => set((p) => playMonth(p, reduce))
            : undefined
      }
      skipLabel={replays ? "replay" : "skip this step"}
      onBack={index > 0 ? back : undefined}
      place={step.place}
      clearBottom={insets.bottom}
      say={
        step.act
          ? `${step.act.say} to continue, or skip this step`
          : playing
            ? "tap the screen to jump a day ahead, or skip this step"
            : `tap ${nextLabel} to continue`
      }
    />
  );

  // --- the screens ---------------------------------------------------------

  let screen: ReactNode;
  if (state.screen === "history") {
    screen = (
      <HistoryView
        status={status}
        scrollRef={historyScroll}
        scrollEnabled={false}
        monthsRef={months}
        onDay={(date) => act("day", (p) => ({ ...p, openDay: date }))}
        onMonth={() => act("swipe")}
      />
    );
  } else if (state.screen === "proof") {
    screen = (
      <ProofView
        month={{
          up: state.wallDay,
          total: PRACTICE_MONTH_DAYS,
          pct: state.wallDay / PRACTICE_MONTH_DAYS,
        }}
        message={PRACTICE_WORD}
        wallRef={wall}
        groupRef={scrub}
        // The wall is inside the uncovered area, so a tap on it would land on
        // nothing. It moves on instead; only the slider itself is for dragging.
        onWallPress={step.anchor === "scrub" && !playing ? next : undefined}
        foot={WALL_FOOT}
        footer={
          <Slider
            style={{ height: TAP, marginHorizontal: -space[2] }}
            minimumValue={0}
            maximumValue={PRACTICE_MONTH_DAYS}
            step={1}
            disabled={playing}
            value={state.wallDay}
            onValueChange={(value) =>
              set((p) => ({ ...p, wallDay: Math.round(value) }))
            }
            onSlidingComplete={() => act("scrub")}
            minimumTrackTintColor={color.inkDim}
            maximumTrackTintColor={color.line}
            thumbTintColor={color.ink}
            accessibilityLabel="Day of the month"
          />
        }
      />
    );
  } else if (down) {
    screen = (
      <Takeover
        down={status.down}
        levers={status.levers}
        playbook={status.playbook}
        todayLevers={logged}
        lastRun={status.lastRun}
        lastDetail={null}
        busy={false}
        refs={{ content: takeover, levers: takeoverLevers }}
        scrollRef={takeoverScroll}
        scrollEnabled={false}
        onLog={(lever, detail) =>
          act("log", (p) => practiceLog(p, lever, detail))
        }
      />
    );
  } else {
    screen = (
      <DashboardView
        status={status}
        entries={status.entries}
        todayLevers={logged}
        week={moodWeek(status.signals, status.today, MOOD_DAYS)}
        scrollRef={homeScroll}
        scrollEnabled={false}
        headerRight={<StateLabel down={status.down} />}
        refs={{ hero, grid, levers, badge, bars, slider }}
        cellRefs={cellRefs}
        editing={state.editing}
        onEditingChange={(editing) =>
          act(editing ? "edit" : "editDone", (p) => ({ ...p, editing }))
        }
        onLever={(lever) => act("log", (p) => practiceLog(p, lever.key))}
        onReorder={(ids) => act("reorder", (p) => practiceReorder(p, ids))}
        onArchive={(lever) =>
          confirmArchive(lever.label, () =>
            act("archive", (p) => practiceArchive(p, lever.id)),
          )
        }
        onAddActivity={(lever) => set((p) => ({ ...p, adding: lever.key }))}
        onDragChange={setDragging}
        onDay={(date) => act("day", (p) => ({ ...p, openDay: date }))}
        onMood={(value) => act("mood", (p) => practiceMood(p, value))}
      />
    );
  }

  return (
    <View style={styles.root}>
      {/* Outside the spotlight, so both halves stay lit on every step: what
          this is, and the way out. Leaving takes one tap and no question. */}
      <View style={[styles.banner, { paddingTop: insets.top }]}>
        <Body style={{ flex: 1, fontSize: size.xs }}>{PRACTICE_BANNER}</Body>
        <TextButton
          title={id === "first" ? "skip tutorial" : "Exit"}
          onPress={() => leave(false)}
        />
      </View>

      {/* The banner has already cleared the status bar, so the screens inside
          must not clear it again. */}
      <SafeAreaInsetsContext.Provider value={{ ...insets, top: 0 }}>
        <View style={{ flex: 1 }}>
          <View
            style={{ flex: 1 }}
            // On an explaining step the screen behind is a picture. Hidden, or
            // a screen reader walks a dashboard whose buttons do nothing.
            accessibilityElementsHidden={!doing && !covered}
            importantForAccessibility={
              !doing && !covered ? "no-hide-descendants" : "auto"
            }
          >
            {screen}

            {state.alert && (
              <Animated.View
                entering={reduce ? undefined : FadeInUp.duration(260)}
                style={styles.alert}
              >
                <View ref={alert} collapsable={false}>
                  <AlertSpecimen days={status.down} />
                </View>
              </Animated.View>
            )}

            {state.openDay && (
              <DayPanel
                panelRef={day}
                reduce={reduce}
                onClose={step.anchor === "day" ? undefined : closeDay}
              >
                <DayDetailView status={status} date={state.openDay} />
              </DayPanel>
            )}
          </View>

          {card}

          {state.adding && (
            <ActivitiesPanel
              lever={state.adding}
              label={
                state.levers.find((l) => l.key === state.adding)?.label ??
                state.adding
              }
              read={() => latest.current.state}
              write={set}
              onDone={closeActivities}
            />
          )}
        </View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

/** Today's cell, large enough to see a single step of brightness. */
function SampleCell({ fill, lit }: { fill: string | null; lit: number }) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`today's cell, ${lit} of ${PRACTICE_LABELS.length} levers lit`}
      style={styles.sample}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: radius.sm,
          borderWidth: 1,
          backgroundColor: fill ?? color.surface,
          borderColor: fill ?? color.lineHi,
        }}
      />
      <Mono style={{ fontSize: size.sm, color: color.inkDim }}>
        {lit} / {PRACTICE_LABELS.length}
      </Mono>
    </View>
  );
}

/** The day sheet's stand-in. See the note at the top on why it is not one. */
function DayPanel({
  children,
  panelRef,
  reduce,
  onClose,
}: {
  children: ReactNode;
  panelRef: RefObject<ViewInstance | null>;
  reduce: boolean;
  onClose?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        accessible={false}
        onPress={onClose}
        style={[StyleSheet.absoluteFill, onClose && styles.backdrop]}
      />
      <Animated.View
        entering={reduce ? undefined : SlideInDown.duration(220)}
        style={styles.panelSlot}
      >
        <View
          ref={panelRef}
          collapsable={false}
          style={[
            styles.panel,
            { paddingBottom: Math.max(insets.bottom, space[4]) + space[3] },
          ]}
        >
          {children}
          {onClose && <Button title="close" onPress={onClose} />}
        </View>
      </Animated.View>
    </View>
  );
}

/**
 * The real activity editor, over the sample's activities.
 *
 * `read` and `write` rather than the rows themselves: the editor loads, edits
 * and reloads through an api, and handing it a new one on every change would
 * restart it mid-edit.
 */
function ActivitiesPanel({
  lever,
  label,
  read,
  write,
  onDone,
}: {
  lever: string;
  label: string;
  read: () => Practice;
  write: (change: (p: Practice) => Practice) => void;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const io = useRef({ read, write });
  useLayoutEffect(() => {
    io.current = { read, write };
  }, [read, write]);

  const api = useMemo<ActivityApi>(() => {
    const rows = () =>
      io.current.read().playbook.filter((a) => a.lever === lever);
    const edit = (change: (all: Practice["playbook"]) => Practice["playbook"]) => {
      io.current.write((p) => ({ ...p, playbook: change(p.playbook) }));
      return { ok: true } as const;
    };
    return {
      load: async () => ({ rows: rows(), error: null }),
      create: async (text) => {
        const check = validateActivityLabel(text);
        if (!check.ok) return { ok: false, error: check.reason };
        const mine = rows();
        if (!canAddActivity(mine.length)) return { ok: false, error: "full" };
        return edit((all) => [
          ...all,
          {
            id: `practice-added-${all.length}-${text}`,
            lever,
            label: normalizeActivityLabel(text),
            use_count: 0,
            last_used_at: null,
            is_pinned: false,
            archived: false,
          },
        ]);
      },
      rename: async (id, text) =>
        edit((all) => all.map((a) => (a.id === id ? { ...a, label: text } : a))),
      remove: async (id) => edit((all) => all.filter((a) => a.id !== id)),
      restore: async () => ({ ok: true }),
    };
  }, [lever]);

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: color.bg }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{
          paddingHorizontal: space[5],
          paddingTop: space[6],
          paddingBottom: insets.bottom + space[8],
        }}
        keyboardShouldPersistTaps="handled"
      >
        <Label style={{ marginBottom: space[6] }}>activities</Label>
        <ActivityManager userId="" lever={lever} leverLabel={label} api={api} />
        <View style={{ marginTop: space[10] }}>
          <Button title="done" onPress={onDone} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[5],
    paddingHorizontal: space[5],
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  alert: {
    position: "absolute",
    top: space[4],
    left: space[4],
    right: space[4],
  },
  sample: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[4],
    marginBottom: space[3],
  },
  day: { fontSize: size.sm, color: color.inkDim, marginBottom: space[2] },
  backdrop: { backgroundColor: "rgba(13, 16, 19, 0.78)" },
  panelSlot: { position: "absolute", left: 0, right: 0, bottom: 0 },
  panel: {
    gap: space[4],
    padding: space[5],
    backgroundColor: color.surface,
    borderTopWidth: 1,
    borderTopColor: color.lineHi,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
});
