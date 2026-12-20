/**
 * The practice copy — made-up data the tutorials run on.
 *
 * The tutorials teach on the real components with sample days underneath, so
 * a lesson can never drift from the app and every step is always possible: a
 * day-one user cannot open a day from last month, and a user with a year of
 * data should not have to archive a real lever to find out how.
 *
 * **Everything here is a pure value and a pure function over it.** No
 * storage, no network, no clock. A client holds one `Practice` in memory,
 * replaces it as the user acts, and drops it when the tutorial ends — so there
 * is nothing to undo, and nothing that could reach a real day.
 *
 * ## The shape of the sample, and why it is exactly this
 *
 * Counting back from today (day 0):
 *
 *     -75 … -59   up
 *     -58         down, one day
 *     -57 … -27   up, 31 days           ← "last run: 31 days"
 *     -26 … -24   down, three days      ← the outage, noted "finals"
 *     -23 … -1    up, except -15 and -8
 *       0         today, nothing logged yet
 *
 * That gives 24 of 30 without hard-coding it, and it makes the last part of
 * the full tutorial honest. Walking through "an outage" does not invent one:
 * it moves the clock back to the morning of -26 and lets the user live the
 * `finals` outage already in the sample. The three days they skip and the
 * 31-day run the recovery screen reports are the ones History shows.
 */

import type { Action, Signal } from "./day";
import { gridFill } from "./grid";
import { splitDetail } from "./levers";
import { MOOD_KIND } from "./mood";
import type { ActivityRow } from "./playbook";
import { addDays, type Entry } from "./uptime";

export type PracticeLever = {
  id: string;
  key: string;
  label: string;
  position: number;
  archived: boolean;
  created_at: string;
  archived_at: string | null;
};

export type PracticeEntry = Entry & { created_at: string };

export type PracticeScreen = "home" | "history" | "proof";

export type Practice = {
  /** The real day the sample was built for. The clock can move; this cannot. */
  origin: string;
  /** The practice clock. */
  today: string;
  entries: PracticeEntry[];
  /** Archived ones included, in position order. */
  levers: PracticeLever[];
  playbook: ActivityRow[];
  signals: Signal[];
  actions: Action[];
  /** Outage start date to its note. */
  outageNotes: Record<string, string>;

  // What is on screen. In the same value as the data so that Back can restore
  // a step by restoring one thing.
  screen: PracticeScreen;
  editing: boolean;
  /** The lever whose activities are open. */
  adding: string | null;
  /** The day that is open. */
  openDay: string | null;
  /** How many days of the sample month the wall has lit. */
  wallDay: number;
  /** The wall is playing its month. */
  playing: boolean;
  /** The sample notification is showing. */
  alert: boolean;
};

export const PRACTICE_LABELS = ["study", "gym", "chores", "read"] as const;

/** The wall's sample word. Never one of `MOTTOS`, so it can spoil nothing. */
export const PRACTICE_WORD = "PROOF";
export const PRACTICE_MONTH_DAYS = 30;

const FIRST = -75;
const OUTAGE_START = -26;
const OUTAGE_DAYS = 3;
/** Single missed days, which are just as much a part of a real month. */
const MISSED = [-58, -15, -8];

/** How many levers fired, cycled over the up days. Covers every brightness. */
const FIRED = [2, 1, 3, 4, 1, 2, 3, 1, 4, 2, 1];

const DETAILS: Record<string, readonly string[]> = {
  study: ["chapter 4", "past paper", "flashcards"],
  gym: ["treadmill", "20 min walk", "treadmill · stretching"],
  chores: ["dishes", "laundry"],
  read: ["10 pages", "one article"],
};

const NOTES = ["short one.", "slept badly.", "late start.", "busy day."];

/**
 * Mood for the thirteen days before today, oldest first. Today is unanswered.
 *
 * The rough stretch sits in the middle because that is the sentence the bars
 * are there to illustrate, and one day is skipped because skipping is normal.
 * The skipped one is the missed day at -8: someone opens that day to see what
 * nothing looks like.
 */
const MOOD: readonly (number | null)[] = [
  72, 68, 75, 60, 46, null, 30, 22, 27, 41, 58, 69, 73,
];

/** A missed day in the recent block, for "an outlined cell". */
export const practiceMissedDay = (origin: string): string =>
  addDays(origin, MISSED[2]);

export const practiceOutageStart = (origin: string): string =>
  addDays(origin, OUTAGE_START);

const stamp = (date: string) => `${date}T12:00:00.000Z`;

const isDown = (n: number) =>
  MISSED.includes(n) || (n >= OUTAGE_START && n < OUTAGE_START + OUTAGE_DAYS);

export function samplePractice(origin: string): Practice {
  const keys: string[] = [...PRACTICE_LABELS];
  const entries: PracticeEntry[] = [];
  const signals: Signal[] = [];

  let up = 0;
  for (let n = FIRST; n < 0; n++) {
    if (isDown(n)) continue;
    const date = addDays(origin, n);
    const count = FIRED[up % FIRED.length];
    for (let i = 0; i < count; i++) {
      // Rotated, so no lever is always the one that fires.
      const key = keys[(up + i) % keys.length];
      const options = DETAILS[key];
      entries.push({
        logged_for: date,
        lever: key,
        // Only the first carries a detail: most real taps have none.
        detail: i === 0 ? options[up % options.length] : null,
        created_at: stamp(date),
      });
    }
    // Any day can be tapped in the History lesson, so every up day says
    // something. `note` is a kind the day sheet already draws.
    signals.push({
      observed_on: date,
      kind: "note",
      value: null,
      detail: NOTES[up % NOTES.length],
    });
    up++;
  }

  MOOD.forEach((value, i) => {
    if (value === null) return;
    signals.push({
      observed_on: addDays(origin, i - MOOD.length),
      kind: MOOD_KIND,
      value,
      detail: null,
    });
  });

  const actions: Action[] = entries.flatMap((e) =>
    splitDetail(e.detail).map((label, i) => ({
      logged_for: e.logged_for,
      lever: e.lever,
      label,
      position: i + 1,
    })),
  );

  const created = stamp(addDays(origin, FIRST));
  const activity = (lever: string, label: string, uses: number) => ({
    id: `practice-activity-${lever}`,
    lever,
    label,
    use_count: uses,
    last_used_at: created,
    is_pinned: false,
    archived: false,
  });

  return {
    origin,
    today: origin,
    entries,
    levers: PRACTICE_LABELS.map((label, i) => ({
      id: `practice-${label}`,
      key: label,
      label,
      position: i + 1,
      archived: false,
      created_at: created,
      archived_at: null,
    })),
    playbook: [
      activity("gym", "20 min walk", 9),
      activity("study", "flashcards", 6),
    ],
    signals,
    actions,
    outageNotes: { [practiceOutageStart(origin)]: "finals" },
    screen: "home",
    editing: false,
    adding: null,
    openDay: null,
    wallDay: 10,
    playing: false,
    alert: false,
  };
}

// --- what the user can do ---------------------------------------------------

export const practiceLogged = (p: Practice): string[] =>
  p.entries.filter((e) => e.logged_for === p.today).map((e) => e.lever);

/** Log a lever for the practice day. Logging a lit one changes nothing. */
export function practiceLog(
  p: Practice,
  lever: string,
  detail: string | null = null,
): Practice {
  if (practiceLogged(p).includes(lever)) return p;
  return {
    ...p,
    entries: [
      ...p.entries,
      { logged_for: p.today, lever, detail, created_at: stamp(p.today) },
    ],
  };
}

/** Today back to nothing logged. */
export const practiceClearToday = (p: Practice): Practice => ({
  ...p,
  entries: p.entries.filter((e) => e.logged_for !== p.today),
});

export const practiceLightAll = (p: Practice): Practice =>
  p.levers
    .filter((l) => !l.archived)
    .reduce((next, l) => practiceLog(next, l.key), p);

export function practiceMood(p: Practice, value: number): Practice {
  return {
    ...p,
    signals: [
      ...p.signals.filter(
        (s) => !(s.kind === MOOD_KIND && s.observed_on === p.today),
      ),
      { observed_on: p.today, kind: MOOD_KIND, value, detail: null },
    ],
  };
}

/** `ids` is the new order of the active levers, first to last. */
export function practiceReorder(p: Practice, ids: readonly string[]): Practice {
  const rank = new Map(ids.map((id, i) => [id, i + 1]));
  return {
    ...p,
    levers: p.levers
      .map((l) => ({ ...l, position: rank.get(l.id) ?? l.position }))
      .sort((a, b) => a.position - b.position),
  };
}

export function practiceArchive(p: Practice, id: string): Practice {
  return {
    ...p,
    levers: p.levers.map((l) =>
      l.id === id ? { ...l, archived: true, archived_at: stamp(p.today) } : l,
    ),
  };
}

/** All four levers back, in their original order, with edit mode closed. */
export const practiceRestoreLevers = (p: Practice): Practice => ({
  ...p,
  editing: false,
  adding: null,
  levers: samplePractice(p.origin).levers,
});

/**
 * The same sample, with the clock on the `missed`-th morning of the outage.
 *
 * `missed` counts whole days gone by, exactly as `downDays` does: 0 is the
 * first morning, with yesterday up and today simply not logged yet, and 3 is
 * the morning the recovery screen appears.
 */
export function practiceOutage(p: Practice, missed: number): Practice {
  const base = samplePractice(p.origin);
  const start = practiceOutageStart(p.origin);
  return {
    ...base,
    today: addDays(start, missed),
    entries: base.entries.filter((e) => e.logged_for < start),
    actions: base.actions.filter((a) => a.logged_for < start),
    signals: base.signals.filter((s) => s.observed_on < start),
    alert: missed === 2,
  };
}

/** The sample cell beside the levers: today's own brightness, or null. */
export const practiceCell = (p: Practice): string | null =>
  gridFill(practiceLogged(p).length, PRACTICE_LABELS.length);
