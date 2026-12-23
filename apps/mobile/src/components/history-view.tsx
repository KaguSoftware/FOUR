import type { ReactNode, RefObject } from "react";
import {
  Pressable,
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";

import { MonthStack } from "@/components/day-grid";
import { Screen } from "@/components/screen";
import { Body, Label, Mono, Rule } from "@/components/ui";
import { ripple } from "@/lib/press";
import type { DerivedStatus } from "@/lib/status";
import { color, radius, size, space } from "@/theme";

/**
 * The incident log, drawn from whatever it is given — see `DashboardView`.
 *
 * Runs and outages render as PEERS in one chronological list — a break is an
 * incident with a name and an end date, not a failure. History is never
 * truncated and never reset.
 */
export function HistoryView({
  status,
  headerRight,
  scrollRef,
  scrollEnabled = true,
  monthsRef,
  onDay,
  onMonth,
  onOutage,
}: {
  status: Pick<
    DerivedStatus,
    | "entries"
    | "today"
    | "runs"
    | "outages"
    | "allTime"
    | "leverSpans"
    | "outageNotes"
  >;
  headerRight?: ReactNode;
  scrollRef?: RefObject<ScrollViewInstance | null>;
  scrollEnabled?: boolean;
  monthsRef?: RefObject<ViewInstance | null>;
  onDay: (date: string) => void;
  /** The calendar settled on another month. */
  onMonth?: () => void;
  /** Opens the note on an outage. Omitted where there is nothing to write to. */
  onOutage?: (startedOn: string) => void;
}) {
  const { entries, today, runs, outages, allTime, leverSpans, outageNotes } =
    status;

  // Interleaved by start date, newest first. Deliberately one list: two lists
  // would rank runs above outages and imply outages are the exceptional case.
  const events = [
    ...runs.map((r) => ({ kind: "run" as const, ...r })),
    ...outages.map((o) => ({ kind: "outage" as const, ...o })),
  ].sort((a, b) => (a.started_on < b.started_on ? 1 : -1));

  return (
    <Screen
      scrollRef={scrollRef}
      scrollEnabled={scrollEnabled}
      headerRight={headerRight}
    >
      {/* All-time figures are monotonic by construction — they only ever go up,
          so there is nothing here that a bad month can take away. They lead the
          screen because the stack below is as long as the account is old, and
          the summary that matters most during a bad week cannot be the thing
          you have to scroll past a year of calendar to reach. */}
      <View style={{ flexDirection: "row", gap: space[8] }}>
        <Figure label="days up, all time" value={allTime.totalDaysUp} />
        <Figure label="longest run" value={allTime.longestRun} unit="d" />
      </View>

      {/* Calendar months rather than a dense block of ninety squares. Each
          month names itself and says how much of it was up, so the span is
          never a guess — and seven columns mean a column IS a weekday, which
          is the question this screen exists to answer.

          One per swipe, not a stack: a year-old account would otherwise be
          thirteen calendars to scroll past before the incidents. Months are
          peers you compare, not a single long document. */}
      <View
        ref={monthsRef}
        collapsable={false}
        style={{ marginTop: space[8] }}
      >
        <MonthStack
          entries={entries}
          today={today}
          spans={leverSpans}
          onPressDay={onDay}
          onPageChange={onMonth}
        />
      </View>

      <Label style={{ marginTop: space[10], marginBottom: space[3] }}>
        incidents
      </Label>

      {events.length === 0 ? (
        <Body tone="mute">
          Nothing yet. The log starts on your first day up.
        </Body>
      ) : (
        events.map((e) => {
          const note =
            e.kind === "outage" ? outageNotes[e.started_on] : undefined;
          const row = (
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: space[3],
                paddingVertical: space[3],
              }}
            >
              <View style={{ flex: 1 }}>
                <Body tone={e.kind === "run" ? "dim" : "degraded"}>
                  {e.kind === "run" ? "run" : "outage"}
                </Body>
                {/* Both ends, not just the start. An interval that shows only
                    where it began reads as ongoing whether it is or not — and
                    "→ now" is the whole difference between a finished outage
                    and the one you are currently in. */}
                <Mono
                  style={{
                    fontSize: size.xs,
                    color: color.inkMute,
                    marginTop: space[1],
                  }}
                >
                  {e.started_on} → {e.ended_on ?? "now"}
                </Mono>
                {e.kind === "outage" && (note || onOutage) && (
                  <Body
                    tone={note ? "dim" : "mute"}
                    style={{ marginTop: space[1] }}
                  >
                    {note ?? "add a note"}
                  </Body>
                )}
              </View>
              <Body tone="mute">
                <Mono style={{ color: color.inkDim, fontSize: size.xs }}>
                  {e.days}
                </Mono>
                {" d"}
              </Body>
            </View>
          );
          return (
            <View key={`${e.kind}-${e.started_on}`}>
              {e.kind === "outage" && onOutage ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Outage, ${e.days} days, from ${e.started_on} to ${e.ended_on ?? "now"}. ${note ?? "No note"}`}
                  accessibilityHint={note ? "Edits the note" : "Adds a note"}
                  onPress={() => onOutage(e.started_on)}
                  android_ripple={ripple()}
                  style={({ pressed }) => ({
                    borderRadius: radius.md,
                    opacity: pressed ? 0.7 : 1,
                  })}
                >
                  {row}
                </Pressable>
              ) : (
                row
              )}
              <Rule />
            </View>
          );
        })
      )}
    </Screen>
  );
}

function Figure({
  label,
  value,
  unit,
}: {
  label: string;
  value: number;
  unit?: string;
}) {
  return (
    <View>
      <Mono
        style={{ fontSize: size.xl, fontFamily: "JetBrainsMono_500Medium" }}
      >
        {value}
        {unit ?? ""}
      </Mono>
      <Label style={{ marginTop: space[1] }}>{label}</Label>
    </View>
  );
}
