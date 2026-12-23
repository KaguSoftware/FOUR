import { supabase } from "./supabase";
import {
  allTime,
  clampBoundaryHour,
  currentRun,
  DAY_BOUNDARY_HOUR,
  deriveIntervals,
  downDays,
  lastCompletedRun,
  leverLabels,
  logicalDateLocal,
  uptimeWindow,
  type Action,
  type ActivityRow,
  type Entry,
  type LeverSpan,
  type Signal,
} from "@four/core";

/**
 * Everything a screen needs, in one pass.
 *
 * The port of `apps/web/lib/system.ts::getStatus()`. Three queries, then every
 * number on screen is DERIVED locally by `@four/core` — the same functions
 * the web app and the monitor run. No server round-trip computes anything, so
 * the dashboard is correct offline as long as the rows are cached.
 *
 * **Server Actions do not port.** The web client goes through `app/actions.ts`;
 * here we talk to Supabase directly, with RLS (`auth.uid() = user_id`, on all
 * eight tables) as the security boundary — exactly as the web *client* already
 * does for reads.
 */

/**
 * An entry, plus when the row was written.
 *
 * Core's `Entry` is deliberately `logged_for`/`lever`/`detail` — every figure
 * it derives keys on the DATE, never on write time. `created_at` is a UI
 * concern only: it is how the undo row knows which of today's taps was last.
 */
export type LoggedEntry = Entry & { created_at: string };

export type LeverRow = {
  id: string;
  key: string;
  label: string;
  position: number;
  archived: boolean;
  created_at: string;
  archived_at: string | null;
};

/**
 * Lever lifespans, for shading past days the way they looked at the time.
 *
 * Timestamps are sliced to their date. That is the UTC date rather than the
 * logical local one, so a lever created within four hours of midnight can land
 * a day either side. It moves one day's denominator by one and nothing else —
 * uptime, runs and every figure key on `entries` and are untouched.
 */
export const leverSpans = (levers: LeverRow[]): LeverSpan[] =>
  levers.map((l) => ({
    created_on: l.created_at.slice(0, 10),
    archived_on: l.archived_at?.slice(0, 10) ?? null,
  }));

/**
 * An activity — a remembered thing that worked, attached to one lever.
 *
 * This IS core's `ActivityRow`; the alias survives because "playbook" is what
 * the table and half the UI call it. Archived rows come back too, because the
 * editor's retired list needs them — every consumer passes the array through
 * `rankActivities`, which drops them.
 */
export type PlaybookItem = ActivityRow;

export type SystemState = {
  user_id: string;
  timezone: string;
  slammed_until: string | null;
  onboarded: boolean;
  /** Postgres `time` as "HH:MM:SS"; null means off, which is the default. */
  daily_reminder_at: string | null;
  /** When the day rolls over. 4 unless the account has changed it. */
  day_boundary_hour: number;
};

/**
 * The account's day boundary, cached for the synchronous `today()`.
 *
 * `today()` is called from everywhere — the outbox, the log sheet, the
 * dashboard — and none of those have a user in hand or can await a query. The
 * value is written once per status load, which is the same moment every screen
 * refreshes anyway.
 *
 * It starts at the default, so the first render before any load is the
 * behaviour every existing install already has rather than a guess.
 */
let boundaryHour = DAY_BOUNDARY_HOUR;

/** Read by `today()`. Set from `loadStatus`, and by the settings screen. */
export function setBoundaryHour(hour: number) {
  boundaryHour = clampBoundaryHour(hour);
}

export const currentBoundaryHour = () => boundaryHour;

/**
 * **Never `logicalDate()` here.** Hermes delegates `Intl` to platform ICU and
 * the behaviour varies by Android version — documented failures include
 * `RangeError: Invalid timezone name!` for valid IANA zones and the options
 * object being ignored outright. It can pass on a test device and fail on a
 * user's, and the failure mode is every date silently shifting by a day.
 *
 * `logicalDateLocal` uses no Intl at all. A phone's `Date` is already in the
 * user's local time, which is the timezone the day boundary actually means.
 */
export const today = () => logicalDateLocal(new Date(), boundaryHour);

export type Status = Awaited<ReturnType<typeof loadStatus>>;

/** The rows every figure is derived from, wherever they came from. */
export type StatusRows = {
  today: string;
  entries: LoggedEntry[];
  /** Archived ones included. */
  levers: LeverRow[];
  playbook: PlaybookItem[];
  signals: Signal[];
  actions: Action[];
  /** Outage start date to the note written on it. */
  outageNotes: Record<string, string>;
};

/**
 * Everything on screen that is computed rather than stored.
 *
 * Separate from `loadStatus` so the tutorials can run the real screens on
 * made-up rows through the same derivation. A second copy of this for the
 * practice data would be a second answer to "how many days have I been up".
 */
export function deriveStatus(rows: StatusRows) {
  const { today: now, entries, levers: allLevers } = rows;
  const { runs, outages } = deriveIntervals(entries, now);
  return {
    today: now,
    entries,
    levers: allLevers.filter((l) => !l.archived),
    playbook: rows.playbook,
    signals: rows.signals,
    actions: rows.actions,
    outageNotes: rows.outageNotes,
    /** For the grid: who existed when, archived included. */
    leverSpans: leverSpans(allLevers),
    /** For the day sheet: what each lever was CALLED, archived included. */
    leverLabels: leverLabels(allLevers),
    todayLevers: entries
      .filter((e) => e.logged_for === now)
      .map((e) => e.lever),
    uptime: uptimeWindow(entries, now),
    run: currentRun(entries, now),
    down: downDays(entries, now),
    runs,
    outages,
    allTime: allTime(entries, now),
    lastRun: lastCompletedRun(entries, now),
  };
}

export type DerivedStatus = ReturnType<typeof deriveStatus>;

export async function loadStatus() {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (!user) {
    // `getUser` does not throw offline: it resolves with no user and a fetch
    // error. Null would tell every screen the user had signed out and replace
    // the cached dashboard with "Signed out.", so a network failure throws.
    // Only the server saying no is a sign-out.
    if (userError && !isAuthRejection(userError)) throw userError;
    return null;
  }

  const now = today();

  const [
    stateRes,
    entryRes,
    playbookRes,
    leverRes,
    milestoneRes,
    signalRes,
    actionRes,
    outageRes,
  ] = await Promise.all([
      supabase
        .from("system_state")
        .select(
          "user_id, timezone, slammed_until, onboarded_at, daily_reminder_at, day_boundary_hour",
        )
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("entries")
        // `created_at` is what orders today's taps against each other. The
        // undo row walks back most-recent-first, and `logged_for` is the same
        // date for every entry it could undo.
        .select("logged_for, lever, detail, created_at")
        .eq("user_id", user.id)
        .order("logged_for", { ascending: true }),
      supabase
        .from("playbook")
        // Unordered on purpose. This sorted differently from the web query —
        // it omitted the `last_used_at` tie-break — so the "top three" on a
        // phone could be a different three from the browser's, which is
        // exactly the divergence core exists to prevent. `rankActivities` is
        // the single answer now, and every consumer goes through it.
        .select("id, lever, label, use_count, last_used_at, is_pinned, archived, created_at")
        .eq("user_id", user.id),
      supabase
        .from("levers")
        // ARCHIVED ROWS INCLUDED, deliberately. The button list filters them
        // out below, but the grid needs to know a lever existed on a past day
        // in order to shade that day the way it looked at the time.
        .select("id, key, label, position, archived, created_at, archived_at")
        .eq("user_id", user.id)
        .order("position", { ascending: true }),
      supabase
        .from("milestones")
        .select("kind, first_hit_on")
        .eq("user_id", user.id)
        .order("first_hit_on", { ascending: false })
        .limit(1)
        .maybeSingle(),
      // For the day sheet, and for today's mood on the dashboard. Unbounded
      // like `entries`, because any day in history can be tapped and a row
      // limit would quietly empty old ones.
      //
      // The retired kinds — `energy`, `sleep`, `note`, `weight` — still come
      // back and still render where they were written. Only `mood` is
      // written; a reading stops being COLLECTED, it does not stop having
      // happened.
      //
      // No `amount`: that column exists only after the optional-weight
      // migration, so selecting it unconditionally would break the dashboard
      // on a database without it, and nothing reads it.
      supabase
        .from("signals")
        .select("observed_on, kind, value, detail")
        .eq("user_id", user.id)
        .order("observed_on", { ascending: true }),
      // The several things done on one lever on one day. `entries` still holds
      // them joined into `detail`; these are the same facts kept apart, so the
      // day sheet can list them rather than showing "treadmill · walk" as if it
      // were one activity with a strange name.
      //
      // Ordered by `position` — actions carry no timestamp by design, so this
      // is the only ordering they have. Unbounded like `entries` and `signals`,
      // because any day in history can be tapped.
      supabase
        .from("actions")
        .select("logged_for, lever, label, position")
        .eq("user_id", user.id)
        .order("position", { ascending: true }),
      // Notes only. Outages themselves are derived from the gaps in `entries`
      // — this table holds the one thing about an outage that cannot be.
      supabase
        .from("outages")
        .select("started_on, note")
        .eq("user_id", user.id)
        .not("note", "is", null),
    ]);

  // Without these two there is no dashboard, only a wrong one: read as `[]`, a
  // failure would draw 0/30 with "Nothing logged yet". Thrown, the caller keeps
  // what it already had and says the system is unreachable.
  // The other tables stay forgiving, as their notes below explain.
  if (entryRes.error) throw entryRes.error;
  if (leverRes.error) throw leverRes.error;

  const row = (stateRes.data ?? {}) as Record<string, unknown>;
  const state: SystemState = {
    user_id: user.id,
    timezone: (row.timezone as string | null) ?? "UTC",
    slammed_until: (row.slammed_until as string | null) ?? null,
    // No row yet means the signup trigger has not run — treat that as
    // un-onboarded rather than crashing, and let onboarding create it.
    onboarded: row.onboarded_at != null,
    daily_reminder_at: (row.daily_reminder_at as string | null) ?? null,
    day_boundary_hour: clampBoundaryHour(
      (row.day_boundary_hour as number | null) ?? DAY_BOUNDARY_HOUR,
    ),
  };

  // Feed the synchronous `today()` before anything derives a date from it. A
  // database without this column reads as the default, so an older server
  // behaves exactly as it always did rather than producing NaN dates.
  setBoundaryHour(state.day_boundary_hour);

  const entries = (entryRes.data ?? []) as LoggedEntry[];
  const signals = (signalRes.data ?? []) as unknown as Signal[];
  // Empty rather than fatal when the table is not there yet: a client that
  // reaches a database without the actions migration still shows every day,
  // falling back to `entries.detail` in the sheet.
  const actions = (actionRes.data ?? []) as unknown as Action[];
  const allLevers = (leverRes.data ?? []) as LeverRow[];
  const playbook = (playbookRes.data ?? []) as PlaybookItem[];
  const outageNotes = Object.fromEntries(
    ((outageRes.data ?? []) as { started_on: string; note: string }[]).map(
      (o) => [o.started_on, o.note],
    ),
  );

  const milestone = milestoneRes.data as
    | { kind: string; first_hit_on: string }
    | null;

  return {
    ...deriveStatus({
      today: now,
      entries,
      levers: allLevers,
      playbook,
      signals,
      actions,
      outageNotes,
    }),
    user,
    state,
    slammed: state.slammed_until !== null && state.slammed_until >= now,
    // Live on screen for 24h after it first landed, then it is history.
    liveMilestone:
      milestone && milestone.first_hit_on >= now ? milestone.kind : null,
    /**
     * The notes could not be read, so `outageNotes` is empty rather than
     * known to be empty. The note sheet must not offer to save over a note it
     * never saw: saving an empty field clears the stored one.
     */
    outageNotesFailed: outageRes.error !== null,
  };
}

/**
 * The server refused the session, as opposed to not being reached.
 *
 * Same rule as `userStillExists` in `session.tsx`: a 4xx from the auth server
 * is an answer, while a network failure (no status) or a 5xx is not.
 */
function isAuthRejection(error: { status?: number }): boolean {
  const status = error.status;
  return typeof status === "number" && status >= 400 && status < 500;
}

/**
 * There is deliberately no `logEntry` / `undoEntry` here.
 *
 * Both existed, and both were a second way to write an entry alongside `send()`
 * in `lib/outbox.ts` — same upserts, same idempotency, different timing
 * behaviour. The log sheet used this pair and awaited the network before it
 * would dismiss; the dashboard used the outbox and felt instant. Two write
 * paths meant two answers to "when does a tap count", so the slow one is gone.
 *
 * Everything that logs or undoes goes through `queueWrite`.
 */

/**
 * Write the device's timezone back to `system_state`.
 *
 * The phone derives its logical day locally and never reads this column, but
 * the server-side monitor does — so if it drifts, the pager fires on a
 * different day than the one the user is looking at.
 */
export async function syncTimeZone(userId: string, timeZone: string) {
  if (!timeZone) return;
  return supabase
    .from("system_state")
    .update({ timezone: timeZone })
    .eq("user_id", userId);
}
