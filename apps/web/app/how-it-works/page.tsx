import type { Metadata } from "next";
import type { ReactNode } from "react";
import {
  addDays,
  gridFill,
  gridRamp,
  monthGrid,
  moodBarHeight,
  moodWeek,
  PRACTICE_LABELS,
  PRACTICE_MONTH_DAYS,
  PRACTICE_WORD,
  samplePractice,
  uptimeWindow,
  WRITTEN_PARTS,
} from "@four/core";

import { BackLink } from "@/app/components/nav-link";
import { Wordmark } from "@/app/components/wordmark";
import { Wall } from "@/app/proof/wall";

export const metadata: Metadata = { title: "How four works — four" };

/**
 * How four works: the phone's eight-part tutorial, written down.
 *
 * The words are `WRITTEN_PARTS` in core, next to the tutorial they come from.
 * The stills are drawn rather than photographed, from the same sample days the
 * phone practises on, so a change to the ramp or the wall changes them too.
 *
 * The sample is built for a fixed date. Nothing here is about today, and a
 * picture that reshuffled itself every morning would be a strange picture.
 */
const DAY = "2026-03-31";
const sample = samplePractice(DAY);

const fired = new Map<string, number>();
for (const e of sample.entries)
  fired.set(e.logged_for, (fired.get(e.logged_for) ?? 0) + 1);

export default function HowItWorksPage() {
  return (
    <main className="mx-auto w-full max-w-md px-5 pt-[max(2rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(3rem,env(safe-area-inset-bottom))]">
      <header className="mb-8 flex items-baseline justify-between">
        <Wordmark page="how four works" />
        <BackLink />
      </header>

      <ol className="flex flex-col gap-12">
        {WRITTEN_PARTS.map((part, i) => (
          <li key={part.id}>
            <h2 className="label mb-3">
              {i + 1} · {part.title}
            </h2>
            <p className="text-ink-dim mb-4 text-sm leading-relaxed">
              {part.body}
            </p>
            {STILLS[part.id]}
          </li>
        ))}
      </ol>
    </main>
  );
}

/** A picture with one sentence for anyone who cannot see it. */
function Still({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="img" aria-label={label}>
      {children}
    </div>
  );
}

function Cell({ fill, today = false }: { fill: string | null; today?: boolean }) {
  return (
    <span
      style={fill ? { backgroundColor: fill } : undefined}
      className={[
        "block aspect-square w-full rounded-[1px] border",
        fill ? "border-transparent" : "bg-surface border-line",
        today
          ? "ring-line-hi ring-1 ring-offset-1 ring-offset-[var(--color-bg)]"
          : "",
      ].join(" ")}
    />
  );
}

const fillOn = (date: string) =>
  gridFill(fired.get(date) ?? 0, PRACTICE_LABELS.length);

const uptime = uptimeWindow(sample.entries, DAY);

const STILLS: Record<string, ReactNode> = {
  number: (
    <Still label={`${uptime.up} of ${uptime.total} days up`}>
      <p className="tabular text-ink flex items-baseline gap-1.5 text-[4rem] leading-none font-medium">
        {uptime.up}
        <span className="text-ink-mute text-2xl">/{uptime.total}</span>
      </p>
    </Still>
  ),

  levers: (
    <Still label="Five cells, from empty to brightest as more levers are lit">
      <div className="flex gap-3">
        {[null, ...gridRamp(PRACTICE_LABELS.length)].map((fill, i) => (
          <div key={i} className="w-12">
            <Cell fill={fill} />
            <p className="tabular text-ink-mute mt-2 text-center text-xs">
              {i}
            </p>
          </div>
        ))}
      </div>
    </Still>
  ),

  grid: (
    <Still label="Thirty sample days at different brightnesses, a few outlined, today ringed">
      <div className="grid grid-cols-10 gap-[3px]">
        {Array.from({ length: 30 }, (_, i) => addDays(DAY, i - 29)).map((d) => (
          <Cell key={d} fill={fillOn(d)} today={d === DAY} />
        ))}
      </div>
    </Still>
  ),

  edit: (
    <Still label="Four levers in edit mode, each with a plus on its corner">
      <div className="grid grid-cols-2 gap-3">
        {PRACTICE_LABELS.map((label, i) => (
          <div
            key={label}
            style={{ transform: `rotate(${i % 3 === 0 ? -1.4 : 1.4}deg)` }}
            className="border-line-hi bg-surface-hi text-ink relative flex min-h-16 items-center justify-center rounded border text-sm font-medium tracking-wide uppercase"
          >
            {label}
            <span className="bg-ink text-bg absolute -top-1.5 -right-1.5 flex h-[22px] w-[22px] items-center justify-center rounded-full text-sm leading-none">
              +
            </span>
          </div>
        ))}
      </div>
    </Still>
  ),

  mood: (
    <Still label="Fourteen days of sample mood bars, with a rough stretch in the middle">
      <div className="flex h-9 items-end gap-[3px]">
        {moodWeek(sample.signals, DAY, 14).map((d) => {
          const h = moodBarHeight(d.value);
          return (
            <span
              key={d.date}
              style={{ height: h > 0 ? `${h * 100}%` : 3 }}
              className={[
                "block flex-1 rounded-sm",
                h > 0 ? "bg-line-hi" : "bg-line",
              ].join(" ")}
            />
          );
        })}
      </div>
    </Still>
  ),

  history: (
    <Still label="One sample month as a calendar">
      <div className="grid grid-cols-7 gap-[3px]">
        {monthGrid(DAY).cells.map((d, i) =>
          d === null ? (
            <span key={`pad-${i}`} />
          ) : (
            <Cell key={d} fill={fillOn(d)} today={d === DAY} />
          ),
        )}
      </div>
    </Still>
  ),

  proof: (
    // Labels itself, from what it actually drew.
    <div className="h-56">
      <Wall
        up={PRACTICE_MONTH_DAYS}
        total={PRACTICE_MONTH_DAYS}
        pct={1}
        message={PRACTICE_WORD}
      />
    </div>
  ),

  outage: (
    <Still label="The notification at two days down, and the recovery screen's heading at three">
      <div className="border-line bg-surface-hi rounded-[10px] border p-4">
        <p className="label">four · now</p>
        <p className="tabular text-ink mt-1 text-base">DOWN 2 DAYS</p>
      </div>
      <p className="text-down mt-5 text-2xl font-medium">DOWN 3 DAYS</p>
      <p className="text-ink-mute mt-2 text-sm">
        last run: <span className="tabular text-ink-dim">31</span> days
      </p>
    </Still>
  ),
};
