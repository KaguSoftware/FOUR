import type { ReactNode, RefObject } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
  type ScrollViewProps,
  type ViewInstance,
} from "react-native";
import { type Entry, type MoodDay } from "@four/core";

import { DayGrid, type CellRefs } from "@/components/day-grid";
import { LeverButtons } from "@/components/lever-buttons";
import { MoodStrip } from "@/components/mood-slider";
import { Screen } from "@/components/screen";
import { Body, Label, Mono } from "@/components/ui";
import type { DerivedStatus, LeverRow } from "@/lib/status";
import { color, size, space } from "@/theme";

export type DashboardRefs = {
  hero?: RefObject<ViewInstance | null>;
  grid?: RefObject<ViewInstance | null>;
  levers?: RefObject<ViewInstance | null>;
  /** The whole mood section, then its two halves. */
  mood?: RefObject<ViewInstance | null>;
  bars?: RefObject<ViewInstance | null>;
  slider?: RefObject<ViewInstance | null>;
  /** The first lever's "+", in edit mode. */
  badge?: RefObject<ViewInstance | null>;
};

/**
 * The dashboard, drawn from whatever it is given.
 *
 * Two callers: the real Home tab, and the tutorials' practice copy. This
 * component holds no data and reaches nothing — every write is a callback —
 * which is what makes it safe to run on made-up days, and what stops the
 * tutorial from ever teaching a screen that no longer exists.
 */
export function DashboardView({
  status,
  entries,
  todayLevers,
  week,
  notice,
  firstRun = false,
  slammed = false,
  headerRight,
  refreshControl,
  scrollRef,
  scrollEnabled = true,
  refs,
  cellRefs,
  editing,
  onEditingChange,
  onLever,
  marks,
  onRename,
  onAdd,
  onReorder,
  onArchive,
  onAddActivity,
  onDragChange,
  onDay,
  onMood,
  moodSaving = false,
  moodFailed = false,
}: {
  status: Pick<
    DerivedStatus,
    "today" | "levers" | "leverSpans" | "uptime" | "run" | "down"
  >;
  /** With anything not yet sent laid on top. */
  entries: Entry[];
  todayLevers: string[];
  week: MoodDay[];
  /** A milestone's flat line. */
  notice?: string | null;
  firstRun?: boolean;
  slammed?: boolean;
  headerRight?: ReactNode;
  refreshControl?: ScrollViewProps["refreshControl"];
  scrollRef?: RefObject<ScrollViewInstance | null>;
  scrollEnabled?: boolean;
  refs?: DashboardRefs;
  cellRefs?: CellRefs;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onLever: (lever: LeverRow) => void;
  /** Per lever key, one flag per activity: done today or not. */
  marks?: Record<string, boolean[]>;
  /** A lever tapped in edit mode. */
  onRename?: (lever: LeverRow) => void;
  onAdd?: () => void;
  onReorder: (ids: string[]) => void;
  onArchive: (lever: LeverRow) => void;
  onAddActivity: (lever: LeverRow) => void;
  onDragChange?: (dragging: boolean) => void;
  onDay: (date: string) => void;
  onMood: (value: number) => void;
  moodSaving?: boolean;
  moodFailed?: boolean;
}) {
  const { today, levers, leverSpans, uptime, run, down } = status;
  const leaveEditing = () => {
    if (editing) onEditingChange(false);
  };

  return (
    <Screen
      scrollRef={scrollRef}
      scrollEnabled={scrollEnabled}
      refreshControl={refreshControl}
      headerRight={headerRight}
      onPressAway={leaveEditing}
    >
      {/* The hero. A 30-day window degrades gracefully — three missed days move
          24/30 to 21/30. It cannot crash to zero, which is exactly why it, and
          not run length, is the number at the top of the screen.

          It keeps its scale. Native type systems pull toward conventional
          heading sizes; if this shrinks into the platform's ramp the dashboard
          becomes a list with a number on it. */}
      <View ref={refs?.hero} collapsable={false}>
        <View style={{ flexDirection: "row", alignItems: "baseline" }}>
          <Mono
            style={{
              fontFamily: "JetBrainsMono_500Medium",
              fontSize: size.hero,
              lineHeight: size.hero * 1.05,
            }}
          >
            {uptime.up}
          </Mono>
          <Mono style={{ fontSize: size.xl, color: color.inkMute }}>
            /{uptime.total}
          </Mono>
        </View>

        <Body tone="mute" style={{ marginTop: space[2] }}>
          days up · last 30d
          {run > 0 ? (
            <Text style={{ color: color.inkDim }}> · current run {run}d</Text>
          ) : null}
        </Body>
      </View>

      {/* First run. Not an outage, not a failure — nothing has happened yet. */}
      {firstRun && (
        <Body tone="dim" style={{ marginTop: space[3] }}>
          Nothing logged yet. One small real thing puts the system up today —
          any one of your levers. One is enough on its own.
        </Body>
      )}

      {/* Good news, delivered in the identical flat line an alert would use —
          that symmetry is what stops it reading as praise. No colour, no
          motion, no badge, nothing awarded. */}
      {notice && (
        <Body tone="dim" style={{ marginTop: space[3] }}>
          {notice}
        </Body>
      )}

      {down > 0 && (
        <Body tone="degraded" style={{ marginTop: space[3] }}>
          down {down} {down === 1 ? "day" : "days"} — do the minimum, get it
          back up.
        </Body>
      )}

      <View
        ref={refs?.grid}
        collapsable={false}
        style={{ marginTop: space[8], marginBottom: space[10] }}
      >
        <DayGrid
          entries={entries}
          today={today}
          spans={leverSpans}
          onPressDay={onDay}
          cellRefs={cellRefs}
        />
        <Shield on={editing} onPress={leaveEditing} />
      </View>

      <View ref={refs?.levers} collapsable={false}>
        <LeverButtons
          levers={levers}
          todayLevers={todayLevers}
          onPress={onLever}
          marks={marks}
          onRename={onRename}
          onAdd={onAdd}
          onReorder={onReorder}
          onArchive={onArchive}
          editing={editing}
          onEditingChange={onEditingChange}
          onAddActivity={onAddActivity}
          onDragChange={onDragChange}
          badgeRef={refs?.badge}
        />
      </View>

      {slammed && (
        <Body tone="mute" style={{ marginTop: space[3] }}>
          slammed mode — still one lever, still ten minutes of anything. the
          pager waits an extra day.
        </Body>
      )}

      {/* Below the levers, always. Logging is what this screen is for, and a
          question placed above the buttons would be a toll gate on it.

          `space[6]`, not `space[10]`: the slider is one row now rather than a
          titled block, so it needs separating from the levers, not its own
          chapter heading's worth of air. */}
      <View
        ref={refs?.mood}
        collapsable={false}
        style={{ marginTop: space[6] }}
      >
        <MoodStrip
          week={week}
          saving={moodSaving}
          onCommit={onMood}
          barsRef={refs?.bars}
          sliderRef={refs?.slider}
        />
        {moodFailed && (
          <Body tone="degraded" style={{ marginTop: space[2] }}>
            Didn&apos;t save. Drag it again when you have a connection.
          </Body>
        )}
        <Shield on={editing} onPress={leaveEditing} />
      </View>
    </Screen>
  );
}

/**
 * Covers a live section while levers are being edited.
 *
 * "Tap outside to finish" has to mean outside, and a day cell or the mood
 * slider under the finger would do its own job instead.
 */
function Shield({ on, onPress }: { on: boolean; onPress: () => void }) {
  if (!on) return null;
  return (
    <Pressable
      accessible={false}
      onPress={onPress}
      style={StyleSheet.absoluteFill}
    />
  );
}

/** The header's "up" or "degraded". */
export function StateLabel({ down }: { down: number }) {
  return (
    <Label style={{ color: down === 0 ? color.inkDim : color.degraded }}>
      {down === 0 ? "up" : "degraded"}
    </Label>
  );
}
