import { supabase } from "./supabase";

/** Short enough to sit on one or two lines of a row. Matches the web action. */
export const OUTAGE_NOTE_MAX = 120;

/**
 * Write a note on an outage — "knee", "finals".
 *
 * An outage is DERIVED from the gap in `entries`, so there is no outage to
 * update: this upserts the one fact about it that cannot be computed, keyed on
 * the day it started. `days` is a leftover `not null` cache column that nothing
 * reads; it is written as 0, exactly as the web action writes it, rather than
 * as a length that would be wrong the next morning.
 *
 * An empty note clears it. Online-only, like activities and levers: a note
 * that needs a connection and does not get one costs nothing.
 */
export async function saveOutageNote(
  userId: string,
  startedOn: string,
  note: string,
): Promise<{ error: string | null }> {
  const { error } = await supabase.from("outages").upsert(
    {
      user_id: userId,
      started_on: startedOn,
      days: 0,
      note: note.trim().slice(0, OUTAGE_NOTE_MAX) || null,
    },
    { onConflict: "user_id,started_on" },
  );
  return { error: error?.message ?? null };
}
