/**
 * The tutorials: what they say, in what order, and when a hint is due.
 *
 * Three layers:
 *
 * 1. `FIRST_STEPS` — three beats on the practice copy, the first time someone
 *    reaches the dashboard on a device. Logs nothing.
 * 2. `FULL_STEPS` — eight parts on the practice copy, whenever asked for.
 * 3. `HINT_COPY` — one card each, on the real app, the first time a feature
 *    matters.
 *
 * All of it is data. A client supplies the spotlight and the components; the
 * words, the order and the rules are here so the browser says the same
 * sentences the phone does, and so a test can walk the whole tutorial without
 * a screen.
 *
 * **Register.** Lowercase, short, flat. No praise: `tutorial.test.ts` scans
 * every string here for the vocabulary of scoring, the same way
 * `monitor.test.ts` scans the milestones.
 */

import {
  practiceClearToday,
  practiceLightAll,
  practiceLog,
  practiceLogged,
  practiceMood,
  practiceOutage,
  practiceRestoreLevers,
  PRACTICE_MONTH_DAYS,
  samplePractice,
  type Practice,
  type PracticeScreen,
} from "./practice";
import { daysBetween, logicalDateLocal } from "./uptime";
import { MOOD_KIND } from "./mood";

// --- seen records and the day clock -----------------------------------------

export type HintId =
  | "mood"
  | "edit"
  | "history"
  | "proof"
  | "outage"
  | "recovery";

export type GuideId = "first" | "full" | HintId;

/** What one device remembers about teaching one user. */
export type GuideRecord = {
  /** Local calendar date the user first reached the dashboard here. */
  firstRun: string;
  /** Each id to the moment it was finished or skipped. */
  seen: Partial<Record<GuideId, string>>;
};

/**
 * The local CALENDAR date, not the logical one.
 *
 * Uptime rolls over at 04:00 because a late session belongs to the day it felt
 * like. "The second day you had the app" is not that question, so midnight is
 * the honest boundary here.
 */
export const calendarDate = (now: Date): string => logicalDateLocal(now, 0);

/** Day 1 is the first day. A clock moved backwards still reads as day 1. */
export const guideDay = (firstRun: string, date: string): number => {
  const n = daysBetween(firstRun, date);
  return Number.isFinite(n) ? Math.max(n, 0) + 1 : 1;
};

/**
 * The record for a device, from whatever it has stored.
 *
 * `legacy` is the old tour's flag: an ISO timestamp of when it was seen. A
 * device that has one has already had an introduction, so it keeps that date
 * as its first run and does not get the new first-open tutorial.
 *
 * Anything unreadable falls back to a fresh record. That can repeat a lesson
 * once, which is recoverable; it can never block the dashboard.
 */
export function readGuide(
  stored: string | null,
  legacy: string | null,
  now: Date,
): GuideRecord {
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as Partial<GuideRecord> | null;
      if (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed.firstRun ?? "")) {
        return {
          firstRun: parsed.firstRun as string,
          seen:
            parsed.seen && typeof parsed.seen === "object" ? parsed.seen : {},
        };
      }
    } catch {
      // Falls through to a fresh record.
    }
  }
  if (legacy !== null) {
    const at = new Date(legacy);
    return {
      firstRun: calendarDate(Number.isNaN(at.getTime()) ? now : at),
      seen: { first: legacy },
    };
  }
  return { firstRun: calendarDate(now), seen: {} };
}

/**
 * Which hint the dashboard owes right now, or null.
 *
 * One at a time, most urgent first. From three days down the recovery screen
 * has replaced the dashboard, and only its own hint may sit over it. The
 * edit-mode hint outranks the mood one so that "the first open on or after day
 * 3" holds even for someone who skipped day 2; mood then waits for the next
 * open.
 */
export function homeHint(opts: {
  guide: GuideRecord;
  date: string;
  down: number;
}): HintId | null {
  const { guide, date, down } = opts;
  const unseen = (id: HintId) => !guide.seen[id];
  if (down >= 3) return unseen("recovery") ? "recovery" : null;
  if (down === 2 && unseen("outage")) return "outage";
  const day = guideDay(guide.firstRun, date);
  if (day >= 3 && unseen("edit")) return "edit";
  if (day >= 2 && unseen("mood")) return "mood";
  return null;
}

// --- copy -------------------------------------------------------------------

export const HINT_COPY: Record<Exclude<HintId, "edit">, string> = {
  mood: "one question, once a day. slide to how it felt and let go. skip it any day: nothing changes your uptime.",
  history: "swipe back in time. tap any day to see what it held.",
  proof:
    "one cell lights for every day up this month. the cells that stay dark spell a message.",
  outage:
    "two days down. nothing is lost: your last run stays on record. log one lever to bring it back up.",
  recovery:
    "this is what a break looks like: an outage, not a failure. your playbook is here.",
};

/** The edit hint is performed, so its sentence arrives in two halves. */
export const EDIT_HINT_HOLD = "hold a lever and they all start to shake.";

/**
 * The second half. With one lever there is nothing to reorder and the last
 * lever cannot be archived, so the card only offers what will work.
 */
export const editHintOptions = (levers: number): string =>
  levers > 1
    ? "from there: drag to reorder, tap + to add an activity, drop on the trash to archive."
    : "from there: tap + to add an activity.";

export const PRACTICE_BANNER = "practice. nothing here is saved.";
export const SKIPPED_COPY = "skipped. replay it from full tutorial.";
export const CORNER_COPY = "everything else is behind full tutorial, any time.";

// --- steps ------------------------------------------------------------------

export type PracticeAnchor =
  | "hero"
  | "levers"
  | "badge"
  | "grid"
  | "today"
  | "missed"
  | "slider"
  | "bars"
  | "months"
  | "day"
  | "wall"
  | "scrub"
  | "alert"
  | "takeover"
  | "takeoverLevers";

/** Something the user did on the practice copy. */
export type PracticeEvent =
  | "log"
  | "day"
  | "dayClosed"
  | "edit"
  | "reorder"
  | "activities"
  | "archive"
  | "editDone"
  | "mood"
  | "swipe"
  | "scrub";

export type Step = {
  id: string;
  /** 1 to 8 in the full tutorial. */
  part?: number;
  screen: PracticeScreen;
  anchor: PracticeAnchor | null;
  text: string | ((p: Practice) => string);
  /** Drawn in the card, above the text. */
  show?: "cell";
  /** Where the card goes when the default would cover the lesson. */
  place?: "above" | "below";
  /** The wall plays its month here, and can be watched again. */
  plays?: boolean;
  /** The button on an explaining step, when "next" is wrong. */
  next?: string;
  /**
   * Present on a step that is performed. `on` is the action that moves it on,
   * `when` an extra condition, `after` a pause in ms so the result can be seen.
   */
  act?: {
    cue: string;
    on: PracticeEvent;
    when?: (p: Practice) => boolean;
    after?: number;
    /** What a screen reader is told to do. */
    say: string;
  };
  /**
   * The state this step starts from.
   *
   * Runs however the step was reached, so skipping a doing step can never
   * leave the next card describing something that is not there.
   */
  enter?: (p: Practice, env: { reduce: boolean }) => Practice;
};

export const stepText = (step: Step, p: Practice): string =>
  typeof step.text === "string" ? step.text : step.text(p);

/** Four levers, nothing logged today, no panel open. */
const clean = (p: Practice): Practice => ({
  ...practiceRestoreLevers(practiceClearToday(p)),
  openDay: null,
});

const closeDay = (p: Practice): Practice => ({ ...p, openDay: null });

const editing = (p: Practice): Practice => ({
  ...p,
  editing: true,
  adding: null,
});

/** For a step that follows a log, in case the log was skipped. */
const atLeastOne = (p: Practice): Practice =>
  practiceLogged(p).length > 0 ? p : practiceLog(p, p.levers[0].key);

/** The wall's month, from the top. Under reduce-motion it is simply finished. */
export const playMonth = (p: Practice, reduce: boolean): Practice =>
  reduce
    ? { ...p, wallDay: PRACTICE_MONTH_DAYS, playing: false }
    : { ...p, wallDay: 0, playing: true };

/** Layer 1. Three beats, nothing logged. */
export const FIRST_STEPS: readonly Step[] = [
  {
    id: "first.number",
    screen: "home",
    anchor: "hero",
    text: "your uptime: how many of the last 30 days had one real thing logged. one lever is enough.",
  },
  {
    id: "first.log",
    screen: "home",
    anchor: "levers",
    text: "done one of these today? tap it. that's all logging is.",
    act: { cue: "tap one", on: "log", after: 500, say: "tap one of the levers" },
  },
  {
    id: "first.see",
    screen: "home",
    anchor: "today",
    text: "that's today, lit. each cell is one day. brighter means more of your levers fired. that's the loop. your own levers are next.",
    enter: atLeastOne,
  },
];

const PRESS_COPY = [
  "tap one.",
  "one lever: lit. that's enough for the day to count. tap another.",
  "two levers: brighter. tap another.",
  "three: brighter again. one more.",
  "four levers: as bright as it gets.",
];

/** Layer 2. Eight parts. */
export const FULL_STEPS: readonly Step[] = [
  // 1. the number
  {
    id: "1.1",
    part: 1,
    screen: "home",
    anchor: "hero",
    text: "this is your uptime.",
  },
  {
    id: "1.2",
    part: 1,
    screen: "home",
    anchor: "hero",
    text: "it counts the last 30 days. here, 24 of them were up.",
  },
  {
    id: "1.3",
    part: 1,
    screen: "home",
    anchor: "hero",
    text: "a day is up if one real thing got logged. one lever is enough.",
  },

  // 2. levers and brightness
  {
    id: "2.1",
    part: 2,
    screen: "home",
    anchor: "levers",
    text: "these are your levers. each one is a real thing you want to do. you're about to press all four, one at a time.",
  },
  {
    id: "2.2",
    part: 2,
    screen: "home",
    anchor: "levers",
    show: "cell",
    place: "above",
    text: (p) => PRESS_COPY[Math.min(practiceLogged(p).length, 4)],
    act: {
      cue: "tap one",
      on: "log",
      when: (p) => practiceLogged(p).length >= 4,
      after: 1000,
      say: "tap each of the four levers",
    },
    enter: practiceClearToday,
  },
  {
    id: "2.3",
    part: 2,
    screen: "home",
    anchor: "today",
    show: "cell",
    text: "four levers: as bright as it gets. one was enough to count, four is the ceiling.",
    enter: practiceLightAll,
  },

  // 3. the grid
  {
    id: "3.1",
    part: 3,
    screen: "home",
    anchor: "grid",
    text: "each cell is one day. the brighter the cell, the more of your levers fired that day.",
    enter: clean,
  },
  {
    id: "3.2",
    part: 3,
    screen: "home",
    anchor: "missed",
    text: "an outlined cell is a day the system was down: nothing got logged. tap one.",
    // Tapping a cell opens that day in the real app, so it does here, and the
    // step moves on once the day has been read and closed.
    act: { cue: "tap one", on: "dayClosed", say: "tap the outlined day" },
    enter: closeDay,
  },
  {
    id: "3.3",
    part: 3,
    screen: "home",
    anchor: "today",
    text: "the dashed ring is today. it lights up when you log, and stays outlined if you don't.",
    enter: closeDay,
  },

  // 4. edit mode
  {
    id: "4.1",
    part: 4,
    screen: "home",
    anchor: "levers",
    place: "above",
    text: "hold a lever until they start to shake. that's edit mode.",
    act: {
      cue: "hold",
      on: "edit",
      say: "touch and hold a lever, or use its edit levers action",
    },
    enter: clean,
  },
  {
    id: "4.2",
    part: 4,
    screen: "home",
    anchor: "levers",
    place: "above",
    text: "drag a lever somewhere else to reorder.",
    act: {
      cue: "drag",
      on: "reorder",
      after: 300,
      say: "drag a lever, or use its move actions",
    },
    enter: editing,
  },
  {
    id: "4.3",
    part: 4,
    screen: "home",
    anchor: "badge",
    text: "tap + to add an activity: a note on what you did. it's optional. a lever with no activities still logs on one tap. once it has some, a tap asks which one you did, or you can just mark it up.",
    act: { cue: "tap +", on: "activities", say: "tap add activity" },
    enter: editing,
  },
  {
    id: "4.4",
    part: 4,
    screen: "home",
    anchor: "levers",
    place: "above",
    text: "drop one on the trash to archive it. four is the ceiling, so archiving makes room.",
    act: {
      cue: "drag to trash",
      on: "archive",
      after: 300,
      say: "drag a lever to the trash, or use its archive action",
    },
    enter: editing,
  },
  {
    id: "4.5",
    part: 4,
    screen: "home",
    anchor: "levers",
    place: "above",
    // The step before can be skipped, and then nothing was archived.
    text: (p) =>
      p.levers.some((l) => l.archived)
        ? "archived. the days you logged with it stay in your history. tap done when you're finished."
        : "archiving keeps every day you logged with a lever. tap done when you're finished.",
    act: { cue: "tap done", on: "editDone", say: "tap done" },
    enter: editing,
  },

  // 5. mood
  {
    id: "5.1",
    part: 5,
    screen: "home",
    anchor: "slider",
    text: "one question, once a day. slide to how today felt, then let go. letting go saves. skip it any day: nothing here changes your uptime.",
    act: { cue: "slide", on: "mood", after: 300, say: "move the slider" },
    enter: clean,
  },
  {
    id: "5.2",
    part: 5,
    screen: "home",
    anchor: "bars",
    text: "the bars are the last 14 days. a rough stretch shows early.",
    enter: (p) =>
      p.signals.some((s) => s.kind === MOOD_KIND && s.observed_on === p.today)
        ? p
        : practiceMood(p, 70),
  },

  // 6. history
  {
    id: "6.1",
    part: 6,
    screen: "history",
    anchor: "months",
    text: "one calendar per month. swipe to go back in time.",
    act: { cue: "swipe", on: "swipe", say: "swipe the calendar" },
    enter: closeDay,
  },
  {
    id: "6.2",
    part: 6,
    screen: "history",
    anchor: "months",
    text: "tap any day to see exactly what it held.",
    act: { cue: "tap a day", on: "day", say: "tap a day" },
    enter: closeDay,
  },
  {
    id: "6.3",
    part: 6,
    screen: "history",
    anchor: "day",
    text: "that's everything that day held.",
    // Skipped past the tap: open one, so there is a day to describe.
    enter: (p) =>
      p.openDay
        ? p
        : { ...p, openDay: p.entries[p.entries.length - 1].logged_for },
  },

  // 7. proof
  {
    id: "7.1",
    part: 7,
    screen: "proof",
    anchor: "wall",
    text: "one cell lights here for every day up this month.",
    enter: (p) => ({ ...closeDay(p), wallDay: 10, playing: false }),
  },
  {
    id: "7.2",
    part: 7,
    screen: "proof",
    anchor: "scrub",
    text: (p) =>
      p.playing
        ? "watch a month go by."
        : "the cells that stay dark spell a message. drag the day to move through the month yourself, or just press next.",
    plays: true,
    enter: (p, { reduce }) => playMonth(p, reduce),
  },

  // 8. an outage
  {
    id: "8.1",
    part: 8,
    screen: "home",
    anchor: "hero",
    text: "now the part nobody wants to see: a break. you're going to skip a few days on purpose.",
    enter: (p) => practiceOutage(p, 0),
  },
  {
    id: "8.2",
    part: 8,
    screen: "home",
    anchor: "hero",
    text: "one day down. the number dips, it doesn't drop to zero. nothing pings you yet.",
    enter: (p) => practiceOutage(p, 1),
  },
  {
    id: "8.3",
    part: 8,
    screen: "home",
    anchor: "alert",
    // Not "one notification, that's all it sends": the monitor pages again at
    // three days and then keeps its own cadence. See `evaluateFade`.
    text: "two days down: the first notification. it stays quiet until then.",
    enter: (p) => practiceOutage(p, 2),
  },
  {
    id: "8.4",
    part: 8,
    screen: "home",
    anchor: "takeover",
    text: "three days down: the recovery screen, with your playbook. your last run stays on record: 31 days.",
    enter: (p) => practiceOutage(p, 3),
  },
  {
    id: "8.5",
    part: 8,
    screen: "home",
    anchor: "takeoverLevers",
    text: "log one lever to bring it back up. one is enough, same as day one.",
    act: { cue: "tap one", on: "log", say: "tap one of the levers" },
    enter: (p) => practiceOutage(p, 3),
  },
  {
    id: "8.6",
    part: 8,
    screen: "home",
    anchor: null,
    text: "a break is an outage, not a failure. history keeps it, with a note if you want one. that's the whole app. back to yours.",
    next: "done",
    enter: atLeastOne,
  },
];

// --- topics -----------------------------------------------------------------

/** The short topics behind "?". Each replays one hint on the practice copy. */
export type TopicId =
  | "logging"
  | "editing"
  | "mood"
  | "history"
  | "proof"
  | "quiet"
  | "restarting";

/** What the dashboard's menu lists. `restarting` is the recovery screen's. */
export const TOPIC_MENU: readonly { id: TopicId; title: string }[] = [
  { id: "logging", title: "logging" },
  { id: "editing", title: "edit mode and activities" },
  { id: "mood", title: "mood" },
  { id: "history", title: "history" },
  { id: "proof", title: "proof" },
  { id: "quiet", title: "what happens if i go quiet" },
];

/** A step of the full tutorial, reused on its own with a hint's words. */
const only = (id: string, as: string, text?: Step["text"]): Step => {
  const found = FULL_STEPS.find((s) => s.id === id) as Step;
  return { ...found, id: as, part: undefined, text: text ?? found.text };
};

export const TOPIC_STEPS: Record<TopicId, readonly Step[]> = {
  // The first-open beat says "that's all logging is", which is true on day
  // one and not once a lever has activities. Anyone can replay this topic
  // later, so it says both halves.
  logging: [
    {
      ...FIRST_STEPS[1],
      text: "done one of these today? tap it. a lever with no activities logs on that tap. one with activities asks which you did, or you can just mark it up.",
    },
  ],
  editing: [
    only("4.1", "topic.edit", EDIT_HINT_HOLD),
    {
      id: "topic.edit.options",
      screen: "home",
      anchor: "levers",
      place: "above",
      text: editHintOptions(4),
      enter: editing,
    },
  ],
  mood: [only("5.1", "topic.mood", HINT_COPY.mood)],
  history: [only("6.1", "topic.history", HINT_COPY.history)],
  // The month plays by itself, then the slider is the user's. Tapping
  // anywhere moves past it, for someone who has seen enough.
  proof: [
    only("7.2", "topic.proof", (p) =>
      p.playing
        ? "watch a month go by."
        : "drag the day to move through the month yourself, or tap anywhere to move on.",
    ),
  ],
  quiet: [
    only("8.3", "topic.alert"),
    only("8.4", "topic.recovery", HINT_COPY.recovery),
  ],
  restarting: [
    only("8.5", "topic.restart"),
    {
      id: "topic.restarted",
      screen: "home",
      anchor: "today",
      text: "back up. the break stays in history as an outage, and your last run keeps its length.",
      enter: atLeastOne,
    },
  ],
};

export type TutorialId = "first" | "full" | TopicId;

export const tutorialSteps = (id: TutorialId): readonly Step[] =>
  id === "first" ? FIRST_STEPS : id === "full" ? FULL_STEPS : TOPIC_STEPS[id];

/** A route parameter is any string. Anything unknown is the full tutorial. */
export const asTutorialId = (value: unknown): TutorialId =>
  // `Object.keys` rather than `in`, which would accept "toString".
  value === "first" || Object.keys(TOPIC_STEPS).includes(value as string)
    ? (value as TutorialId)
    : "full";

export const FULL_PARTS = 8;

/** "part 2 / 8" in the full tutorial, "1 / 3" in a short one, or nothing. */
export function stepCounter(steps: readonly Step[], index: number): string {
  const s = steps[index];
  if (s.part) return `part ${s.part} / ${FULL_PARTS}`;
  return steps.length > 1 ? `${index + 1} / ${steps.length}` : "";
}

// --- the runner -------------------------------------------------------------

/**
 * Where a running tutorial is.
 *
 * `starts` holds the state every step so far BEGAN with, this one last. That
 * is what makes Back exact: it restores a value rather than trying to undo
 * whatever the user did since.
 */
export type Run = {
  index: number;
  state: Practice;
  starts: readonly Practice[];
};

const begin = (s: Step, p: Practice, reduce: boolean): Practice => ({
  ...(s.enter ? s.enter(p, { reduce }) : p),
  // Last, because an `enter` may rebuild the sample from scratch.
  screen: s.screen,
});

export function startRun(
  steps: readonly Step[],
  today: string,
  reduce: boolean,
): Run {
  const state = begin(steps[0], samplePractice(today), reduce);
  return { index: 0, state, starts: [state] };
}

/** The next step, or null when this was the last. */
export function nextRun(
  steps: readonly Step[],
  run: Run,
  reduce: boolean,
): Run | null {
  const next = steps[run.index + 1];
  if (!next) return null;
  const state = begin(next, run.state, reduce);
  return { index: run.index + 1, state, starts: [...run.starts, state] };
}

/** The previous step, as it was when it began. On the first, no change. */
export function backRun(run: Run): Run {
  if (run.index === 0) return run;
  const starts = run.starts.slice(0, -1);
  return { index: run.index - 1, state: starts[starts.length - 1], starts };
}

// --- the written version ----------------------------------------------------

/**
 * The eight parts as short written sections, for the browser's "How four
 * works" page. The same sentences, minus the ones that tell you to do
 * something you cannot do on a page.
 */
export const WRITTEN_PARTS: readonly {
  id: string;
  title: string;
  body: string;
}[] = [
  {
    id: "number",
    title: "the number",
    body: "this is your uptime. it counts the last 30 days. here, 24 of them were up. a day is up if one real thing got logged. one lever is enough.",
  },
  {
    id: "levers",
    title: "levers and brightness",
    body: "these are your levers. each one is a real thing you want to do. one lever: lit. that's enough for the day to count. four levers: as bright as it gets. one was enough to count, four is the ceiling.",
  },
  {
    id: "grid",
    title: "the grid",
    body: "each cell is one day. the brighter the cell, the more of your levers fired that day. an outlined cell is a day the system was down: nothing got logged. the ring is today.",
  },
  {
    id: "edit",
    title: "edit mode",
    body: "on the phone app, hold a lever and they all start to shake. from there: drag to reorder, tap + to add an activity, drop on the trash to archive. here, levers and activities are in settings. the days you logged with an archived lever stay in your history.",
  },
  {
    id: "mood",
    title: "mood",
    body: HINT_COPY.mood,
  },
  {
    id: "history",
    title: "history",
    body: "one calendar per month. tap any day to see exactly what it held.",
  },
  {
    id: "proof",
    title: "proof",
    body: "one cell lights here for every day up this month. the cells that stay dark spell a message. it gets clearer as the month fills.",
  },
  {
    id: "outage",
    title: "an outage",
    body: "one day down. the number dips, it doesn't drop to zero. two days down: the first notification. three days down: the recovery screen, with your playbook. your last run stays on record. log one lever to bring it back up. a break is an outage, not a failure.",
  },
];
