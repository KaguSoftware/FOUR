"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  calendarDate,
  HINT_COPY,
  homeHint,
  readGuide,
  type GuideRecord,
  type HintId,
} from "@four/core";

/**
 * A hint, as a quiet line on the screen it is about.
 *
 * The phone says these with a spotlight. Here the same sentence sits in place
 * and goes away for good with one tap. Nothing is dimmed, nothing is covered,
 * and nothing marks that it exists.
 *
 * Which one is due, and what it says, comes from `@four/core`, so the two
 * clients cannot disagree. What has been seen is per browser, per user, like
 * it is per device on the phone — `localStorage`, never a column.
 *
 * There is no edit-mode note: holding a lever does nothing in a browser, and
 * levers and activities are edited in settings.
 */

const keyFor = (userId: string) => `four.guide.v1.${userId}`;
const listeners = new Set<() => void>();

/** Null when storage is blocked, which reads as "say nothing". */
function read(userId: string): string | null {
  try {
    // "" for a first visit: storage works, there is just nothing in it.
    return localStorage.getItem(keyFor(userId)) ?? "";
  } catch {
    return null;
  }
}

function write(userId: string, record: GuideRecord) {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(record));
  } catch {
    // It may be shown once more. Harmless.
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function HintNote({
  id,
  userId,
  down = 0,
  relevant = true,
  className = "",
}: {
  id: Exclude<HintId, "edit">;
  userId: string;
  /** Whole days down. Decides which of the dashboard's hints is due. */
  down?: number;
  relevant?: boolean;
  className?: string;
}) {
  // The server cannot know, so it renders nothing and so does hydration.
  const stored = useSyncExternalStore(
    subscribe,
    () => read(userId),
    () => null,
  );

  // The first page a user opens here starts the clock that "day 2" counts from.
  useEffect(() => {
    if (stored === "") write(userId, readGuide(null, null, new Date()));
  }, [stored, userId]);

  if (!stored || !relevant) return null;

  const now = new Date();
  const guide = readGuide(stored, null, now);
  const due =
    id === "history" || id === "proof"
      ? !guide.seen[id]
      : homeHint({
          guide: { ...guide, seen: { ...guide.seen, edit: "web" } },
          date: calendarDate(now),
          down,
        }) === id;
  if (!due) return null;

  return (
    <div
      role="note"
      className={[
        "border-line-hi bg-surface flex items-center gap-3 rounded border py-1 pr-1 pl-3",
        className,
      ].join(" ")}
    >
      <p className="text-ink flex-1 py-2 text-xs leading-relaxed">
        {HINT_COPY[id]}
      </p>
      <button
        type="button"
        onClick={() =>
          write(userId, {
            ...guide,
            seen: { ...guide.seen, [id]: now.toISOString() },
          })
        }
        className="text-ink-dim hover:text-ink min-h-11 min-w-11 px-2 text-xs transition-colors"
      >
        ok
      </button>
    </div>
  );
}
