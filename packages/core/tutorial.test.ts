import { describe, expect, it } from "vitest";

import { dayDetail, leverLabels } from "./day";
import { moodWeek } from "./mood";
import { monthsBetween } from "./month";
import { MOTTOS } from "./pixels";
import {
  PRACTICE_WORD,
  practiceArchive,
  practiceCell,
  practiceLog,
  practiceLogged,
  practiceMissedDay,
  practiceMood,
  practiceOutage,
  practiceOutageStart,
  practiceReorder,
  samplePractice,
} from "./practice";
import {
  asTutorialId,
  backRun,
  calendarDate,
  CORNER_COPY,
  EDIT_HINT_HOLD,
  editHintOptions,
  FIRST_STEPS,
  FULL_PARTS,
  FULL_STEPS,
  guideDay,
  HINT_COPY,
  homeHint,
  nextRun,
  PRACTICE_BANNER,
  readGuide,
  SKIPPED_COPY,
  startRun,
  stepCounter,
  stepText,
  TOPIC_MENU,
  TOPIC_STEPS,
  WRITTEN_PARTS,
  type GuideRecord,
  type Run,
  type Step,
} from "./tutorial";
import {
  currentRun,
  deriveIntervals,
  downDays,
  lastCompletedRun,
  uptimeWindow,
} from "./uptime";

const TODAY = "2026-03-01";

describe("the sample", () => {
  const p = samplePractice(TODAY);

  it("reads 24 of 30 with nothing logged today", () => {
    expect(uptimeWindow(p.entries, TODAY)).toEqual({ up: 24, total: 30 });
    expect(practiceLogged(p)).toEqual([]);
    expect(downDays(p.entries, TODAY)).toBe(0);
  });

  it("reads the same on any date, including across a year and a leap day", () => {
    for (const d of ["2026-01-01", "2028-03-01", "2026-12-31", "2026-07-15"]) {
      expect(uptimeWindow(samplePractice(d).entries, d).up, d).toBe(24);
    }
  });

  it("holds a 31-day run and then the three-day outage noted finals", () => {
    const { runs, outages } = deriveIntervals(p.entries, TODAY);
    const finals = outages.find((o) => p.outageNotes[o.started_on]);
    expect(finals?.days).toBe(3);
    expect(p.outageNotes[finals!.started_on]).toBe("finals");
    expect(Math.max(...runs.map((r) => r.days))).toBe(31);
  });

  it("covers every brightness and at least two months", () => {
    const counts = new Map<string, number>();
    for (const e of p.entries)
      counts.set(e.logged_for, (counts.get(e.logged_for) ?? 0) + 1);
    expect([...new Set(counts.values())].sort()).toEqual([1, 2, 3, 4]);
    expect(
      monthsBetween(p.entries[0].logged_for, TODAY).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it("gives every up day something to read", () => {
    const labels = leverLabels(p.levers);
    for (const date of new Set(p.entries.map((e) => e.logged_for))) {
      const day = dayDetail(date, p.entries, p.signals, labels, TODAY, p.actions);
      expect(day.levers.length, date).toBeGreaterThan(0);
      expect(day.levers.some((l) => l.actions.length > 0), date).toBe(true);
      expect(day.signals.some((s) => s.detail), date).toBe(true);
    }
  });

  it("has a rough stretch in the middle of the mood fortnight", () => {
    const week = moodWeek(p.signals, TODAY, 14).map((d) => d.value);
    expect(week[13]).toBeNull();
    const low = Math.min(...week.filter((v): v is number => v !== null));
    const at = week.indexOf(low);
    expect(at).toBeGreaterThan(3);
    expect(at).toBeLessThan(10);
  });

  it("uses a word the real wall never shows", () => {
    expect(MOTTOS).not.toContain(PRACTICE_WORD);
  });

  it("has a missed day in the block the dashboard draws", () => {
    const missed = practiceMissedDay(TODAY);
    expect(p.entries.some((e) => e.logged_for === missed)).toBe(false);
    // And nothing else either, so opening it shows an empty day.
    expect(p.signals.some((s) => s.observed_on === missed)).toBe(false);
  });
});

describe("acting on the sample", () => {
  const p = samplePractice(TODAY);

  it("never changes the value it was given", () => {
    const before = JSON.stringify(p);
    practiceLog(p, "gym");
    practiceMood(p, 12);
    practiceArchive(p, p.levers[0].id);
    practiceReorder(p, p.levers.map((l) => l.id).reverse());
    practiceOutage(p, 2);
    expect(JSON.stringify(p)).toBe(before);
  });

  it("ignores a second tap on a lit lever", () => {
    const once = practiceLog(p, "gym");
    expect(practiceLog(once, "gym")).toBe(once);
  });

  it("brightens the cell with each lever", () => {
    const fills = [practiceCell(p)];
    let next = p;
    for (const l of p.levers) {
      next = practiceLog(next, l.key);
      fills.push(practiceCell(next));
    }
    expect(fills[0]).toBeNull();
    expect(new Set(fills).size).toBe(5);
  });

  it("lives the finals outage one morning at a time", () => {
    const up = [0, 1, 2, 3].map((missed) => {
      const o = practiceOutage(p, missed);
      expect(downDays(o.entries, o.today)).toBe(missed);
      return uptimeWindow(o.entries, o.today).up;
    });
    // Dips by one a day. It never drops to zero.
    expect(up).toEqual([29, 28, 27, 26]);
  });

  it("reports the 31-day run, and comes back up with one log", () => {
    const down = practiceOutage(p, 3);
    expect(lastCompletedRun(down.entries, down.today)?.days).toBe(31);
    const back = practiceLog(down, "read");
    expect(downDays(back.entries, back.today)).toBe(0);
    expect(currentRun(back.entries, back.today)).toBe(1);
    const outage = deriveIntervals(back.entries, back.today).outages.at(-1);
    expect(outage?.days).toBe(3);
    expect(back.outageNotes[outage!.started_on]).toBe("finals");
    expect(outage!.started_on).toBe(practiceOutageStart(TODAY));
  });
});

/** Every step, reached by pressing "skip" or "next" and nothing else. */
function walk(steps: readonly Step[], reduce = false): Run[] {
  const runs = [startRun(steps, TODAY, reduce)];
  for (;;) {
    const next = nextRun(steps, runs[runs.length - 1], reduce);
    if (!next) return runs;
    runs.push(next);
  }
}

const everySet: [string, readonly Step[]][] = [
  ["first", FIRST_STEPS],
  ["full", FULL_STEPS],
  ...Object.entries(TOPIC_STEPS),
];

describe("walking the tutorials", () => {
  it("reaches the end of every one by skipping everything", () => {
    for (const [name, steps] of everySet) {
      expect(walk(steps).length, name).toBe(steps.length);
      expect(walk(steps, true).length, name).toBe(steps.length);
    }
  });

  it("never describes something that is not there, even when skipping", () => {
    const at = (id: string, runs: Run[]) =>
      runs[FULL_STEPS.findIndex((s) => s.id === id)].state;
    const runs = walk(FULL_STEPS);

    expect(practiceLogged(at("2.3", runs))).toHaveLength(4);
    expect(practiceLogged(at("3.1", runs))).toHaveLength(0);
    expect(at("4.3", runs).editing).toBe(true);
    // 4.4 was skipped, so 4.5 must not claim a lever was archived.
    const last4 = FULL_STEPS.find((s) => s.id === "4.5")!;
    expect(stepText(last4, at("4.5", runs))).not.toMatch(/^archived/);
    expect(at("5.1", runs).levers.every((l) => !l.archived)).toBe(true);
    expect(moodWeek(at("5.2", runs).signals, TODAY, 14)[13].value).not.toBeNull();
    expect(at("6.3", runs).openDay).not.toBeNull();
    expect(at("7.1", runs).openDay).toBeNull();
    expect(at("8.3", runs).alert).toBe(true);
    expect(practiceLogged(at("8.6", runs)).length).toBeGreaterThan(0);
  });

  it("restores an archived lever and the original order after part 4", () => {
    const i = FULL_STEPS.findIndex((s) => s.id === "4.5");
    const run = walk(FULL_STEPS)[i];
    const messy = {
      ...run,
      state: practiceArchive(
        practiceReorder(
          run.state,
          run.state.levers.map((l) => l.id).reverse(),
        ),
        run.state.levers[0].id,
      ),
    };
    const after = nextRun(FULL_STEPS, messy, false)!.state;
    expect(after.levers).toEqual(samplePractice(TODAY).levers);
    expect(after.editing).toBe(false);
  });

  it("puts the state back exactly as it was on back", () => {
    const start = startRun(FULL_STEPS, TODAY, false);
    const second = nextRun(FULL_STEPS, start, false)!;
    const third = nextRun(FULL_STEPS, second, false)!;
    const touched = { ...third, state: practiceLog(third.state, "gym") };
    expect(backRun(touched)).toEqual(second);
    expect(backRun(backRun(touched))).toEqual(start);
    expect(backRun(start)).toBe(start);
  });

  it("shows a finished wall instead of a timelapse under reduce motion", () => {
    const i = FULL_STEPS.findIndex((s) => s.id === "7.2");
    expect(walk(FULL_STEPS, true)[i].state).toMatchObject({
      playing: false,
      wallDay: 30,
    });
    expect(walk(FULL_STEPS)[i].state).toMatchObject({ playing: true, wallDay: 0 });
  });

  it("numbers eight parts in order", () => {
    const parts = FULL_STEPS.map((s) => s.part);
    expect([...new Set(parts)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(stepCounter(FULL_STEPS, 0)).toBe(`part 1 / ${FULL_PARTS}`);
    expect(stepCounter(FIRST_STEPS, 1)).toBe("2 / 3");
    expect(stepCounter(TOPIC_STEPS.logging, 0)).toBe("");
  });

  it("reads any route parameter safely", () => {
    expect(asTutorialId("first")).toBe("first");
    expect(asTutorialId("mood")).toBe("mood");
    for (const bad of [undefined, "", "toString", ["mood"], "nope"])
      expect(asTutorialId(bad)).toBe("full");
  });
});

describe("what a device remembers", () => {
  const now = new Date(2026, 2, 5, 9, 0);

  it("starts a new user on day 1 with nothing seen", () => {
    expect(readGuide(null, null, now)).toEqual({
      firstRun: "2026-03-05",
      seen: {},
    });
  });

  it("takes the old tour's timestamp as the first run, and skips the intro", () => {
    const legacy = new Date(2026, 1, 1, 12, 0).toISOString();
    const g = readGuide(null, legacy, now);
    expect(g.firstRun).toBe("2026-02-01");
    expect(g.seen.first).toBe(legacy);
  });

  it("prefers its own record over the old flag", () => {
    const own: GuideRecord = { firstRun: "2026-03-04", seen: { mood: "x" } };
    expect(readGuide(JSON.stringify(own), "2020-01-01", now)).toEqual(own);
  });

  it("survives anything it cannot read", () => {
    for (const bad of ["", "{", "null", "[]", '{"firstRun":5}', '{"seen":1}'])
      expect(readGuide(bad, null, now).firstRun, bad).toBe("2026-03-05");
    expect(readGuide(null, "not a date", now).firstRun).toBe("2026-03-05");
    expect(
      readGuide('{"firstRun":"2026-03-01","seen":null}', null, now).seen,
    ).toEqual({});
  });

  it("counts calendar days, so midnight turns the day and 04:00 does not", () => {
    const late = calendarDate(new Date(2026, 2, 5, 23, 50));
    const after = calendarDate(new Date(2026, 2, 6, 0, 10));
    expect(guideDay(late, late)).toBe(1);
    expect(guideDay(late, after)).toBe(2);
    // A clock set backwards is still day 1, never day 0 or less.
    expect(guideDay(after, late)).toBe(1);
  });
});

describe("which hint is due", () => {
  const due = (date: string, down = 0, seen: GuideRecord["seen"] = {}) =>
    homeHint({ guide: { firstRun: "2026-03-01", seen }, date, down });

  it("says nothing on day 1", () => {
    expect(due("2026-03-01")).toBeNull();
  });

  it("shows mood on day 2 and edit mode from day 3", () => {
    expect(due("2026-03-02")).toBe("mood");
    expect(due("2026-03-03", 0, { mood: "x" })).toBe("edit");
    expect(due("2026-03-20")).toBe("edit");
    expect(due("2026-03-20", 0, { edit: "x" })).toBe("mood");
    expect(due("2026-03-20", 0, { edit: "x", mood: "x" })).toBeNull();
  });

  it("puts an outage first, and only the recovery hint over the recovery screen", () => {
    expect(due("2026-03-20", 2)).toBe("outage");
    expect(due("2026-03-20", 3)).toBe("recovery");
    expect(due("2026-03-20", 9, { recovery: "x" })).toBeNull();
  });
});

describe("the voice", () => {
  const copy: string[] = [
    ...everySet.flatMap(([, steps]) =>
      walk(steps).flatMap((r) => {
        const s = steps[r.index];
        return [
          stepText(s, r.state),
          s.next ?? "",
          s.act?.cue ?? "",
          s.act?.say ?? "",
        ];
      }),
    ),
    // The live sentences a skipping walk never reaches.
    ...[1, 2, 3, 4].map((n) => {
      const s = FULL_STEPS.find((x) => x.id === "2.2")!;
      const p = samplePractice(TODAY);
      return stepText(
        s,
        p.levers.slice(0, n).reduce((a, l) => practiceLog(a, l.key), p),
      );
    }),
    ...Object.values(HINT_COPY),
    EDIT_HINT_HOLD,
    editHintOptions(1),
    editHintOptions(4),
    PRACTICE_BANNER,
    SKIPPED_COPY,
    CORNER_COPY,
    ...TOPIC_MENU.map((t) => t.title),
    ...WRITTEN_PARTS.flatMap((p) => [p.title, p.body]),
  ];

  it("is lowercase", () => {
    for (const s of copy) expect(s).toBe(s.toLowerCase());
  });

  it("never praises or scores", () => {
    const banned =
      /\b(badge|badges|points?|scored?|streaks?|rewards?|award\w*|congrat\w*|leaderboard|coins?|level up|unlocked?|trophy|achievement|great|nice|well done|good job|awesome)\b|!/i;
    for (const s of copy) expect(s).not.toMatch(banned);
  });

  it("says skipping mood costs nothing wherever it asks for mood", () => {
    const asks = copy.filter((s) => s.startsWith("one question"));
    expect(asks.length).toBeGreaterThan(0);
    for (const s of asks) expect(s).toMatch(/skip it any day: nothing/);
  });

  it("offers one-lever users only what will work", () => {
    expect(editHintOptions(1)).not.toMatch(/reorder|trash/);
  });
});
