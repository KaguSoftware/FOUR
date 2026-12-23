import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  addDays,
  calendarDate,
  readGuide,
  type GuideId,
  type GuideRecord,
} from "@four/core";

import { createStore } from "./store";

/**
 * What this device remembers about teaching this user.
 *
 * Device-local on purpose, same key shape as the outbox. `system_state` would
 * sync the flags across devices, but "has this PERSON been taught" is not the
 * question: a new phone deserves the introduction once even for an old
 * account. Keyed per user, so a shared device teaches each account once.
 *
 * The rules — what counts as day 2, which hint is due, how the `tour.v1` flag
 * of earlier builds is read — are in `@four/core/tutorial`, where they are tested. This file is
 * storage and who gets told.
 *
 * **In memory first, AsyncStorage behind it**, like the outbox. A dismissed
 * hint is gone on the next frame rather than after a disk round trip, and a
 * disk that refuses the write cannot trap anyone in a tutorial: the store
 * still says seen until the app is next opened.
 */

const keyFor = (userId: string) => `guide.v2.${userId}`;

/** The old tour's flag. Read once to place an existing install in time. */
const legacyKeyFor = (userId: string) => `tour.v1.${userId}`;

type Loaded = { userId: string; record: GuideRecord };

export const guideStore = createStore<Loaded | null>(null);

function persist({ userId, record }: Loaded) {
  AsyncStorage.setItem(keyFor(userId), JSON.stringify(record)).catch(() => {
    // It may be shown once more on another day. Harmless.
  });
}

/**
 * Load the record, creating it on the first visit to the dashboard.
 *
 * Creating it IS recording the first-run date, so only the dashboard calls
 * this — "the day the user first reached the dashboard on this device".
 */
export async function loadGuide(userId: string): Promise<void> {
  if (guideStore.get()?.userId === userId) return;

  let record: GuideRecord;
  try {
    const [stored, legacy] = await Promise.all([
      AsyncStorage.getItem(keyFor(userId)),
      AsyncStorage.getItem(legacyKeyFor(userId)),
    ]);
    record = readGuide(stored, legacy, new Date());
    if (stored === null) persist({ userId, record });
  } catch {
    // Storage failing must read as "already introduced" — the recoverable
    // direction. The wrong default runs a tutorial on every launch.
    record = readGuide(null, new Date().toISOString(), new Date());
  }

  // A second caller may have finished first, with something already seen.
  if (guideStore.get()?.userId === userId) return;
  guideStore.set({ userId, record });
}

/** Finished or skipped — never "started", so an interruption brings it back. */
export function markSeen(id: GuideId) {
  const loaded = guideStore.get();
  if (!loaded || loaded.record.seen[id]) return;
  const next: Loaded = {
    userId: loaded.userId,
    record: {
      ...loaded.record,
      seen: { ...loaded.record.seen, [id]: new Date().toISOString() },
    },
  };
  guideStore.set(next);
  persist(next);
}

/**
 * DEVELOPMENT ONLY: make the tutorial clock read as day `day`, without waiting.
 *
 * Moves this device's recorded first-run date back so "today" is day N, and
 * forgets which hints were seen so the ones due on that day show again. The
 * introduction is left as seen. Nothing but the device's tutorial record
 * changes: no entry is written, and the real date and every uptime figure are
 * untouched — which changing the phone's clock would not guarantee.
 *
 * Called only from a row that renders when `__DEV__` is true, so a release
 * build never reaches it.
 */
export function devSetGuideDay(day: number) {
  const loaded = guideStore.get();
  if (!loaded) return;
  const { first, full } = loaded.record.seen;
  const next: Loaded = {
    userId: loaded.userId,
    record: {
      firstRun: addDays(calendarDate(new Date()), -(Math.max(day, 1) - 1)),
      seen: {
        ...(first ? { first } : {}),
        ...(full ? { full } : {}),
      },
    },
  };
  hintShown.set(false);
  guideStore.set(next);
  persist(next);
}

/** DEVELOPMENT ONLY: forget everything, so the introduction plays again. */
export function devResetGuide() {
  const loaded = guideStore.get();
  if (!loaded) return;
  const next: Loaded = {
    userId: loaded.userId,
    record: { firstRun: calendarDate(new Date()), seen: {} },
  };
  hintShown.set(false);
  guideStore.set(next);
  persist(next);
}

/**
 * Whether the dashboard should point at the "full tutorial" button once.
 *
 * Set when the first-open tutorial is finished, consumed by the dashboard it
 * returns to. In memory only: it is one line at one moment, not a lesson owed.
 */
export const pointAtCorner = createStore(false);

/**
 * A hint has already been shown since the app was last opened.
 *
 * One card per open. Someone who comes back after a week is owed two, and two
 * cards in a row is the tour this replaced. Cleared when the app returns to
 * the foreground — see `useHomeHint`.
 */
export const hintShown = createStore(false);
