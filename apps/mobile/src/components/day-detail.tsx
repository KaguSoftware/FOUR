import { View } from "react-native";
import { dayDetail } from "@four/core";

import { Body, Label, Mono } from "@/components/ui";
import type { DerivedStatus } from "@/lib/status";
import { color, radius, size, space } from "@/theme";

/**
 * What a day held, without the sheet around it.
 *
 * The real app shows this in a native sheet (`app/day.tsx`); the tutorial
 * shows it in a panel it can point at. One body, so the lesson and the app
 * cannot come to describe a day differently.
 */
export function DayDetailView({
  status,
  date,
}: {
  status: Pick<
    DerivedStatus,
    "entries" | "signals" | "leverLabels" | "today" | "actions"
  >;
  date: string;
}) {
  const detail = dayDetail(
    date,
    status.entries,
    status.signals,
    status.leverLabels,
    status.today,
    status.actions,
  );
  const notes = detail.signals.filter((s) => s.detail);
  const scalars = detail.signals.filter((s) => s.value !== null);
  const nothing = detail.empty && detail.signals.length === 0;

  return (
    <View style={{ gap: space[4] }}>
      <Label>{longDate(date)}</Label>

      {detail.future ? (
        <Body tone="mute">Hasn&rsquo;t happened yet.</Body>
      ) : nothing ? (
        <Body tone="mute">No entry for this day.</Body>
      ) : (
        <>
          {detail.levers.map((l) => (
            <View
              key={l.key}
              style={{
                backgroundColor: color.surfaceHi,
                borderColor: color.line,
                borderWidth: 1,
                borderRadius: radius.sm,
                paddingHorizontal: space[3],
                paddingVertical: space[3],
                gap: space[1],
              }}
            >
              <Body tone="ink">{l.label}</Body>
              {/* One line per thing done, rather than one run-on string.
                  Logging "treadmill" and then "walk" used to render as
                  `treadmill · walk`, which read as a single activity with an
                  invented name instead of the two things it actually was.

                  The lever is still listed ONCE however many actions it holds
                  — it is the lever that fired, and that is what uptime counts.

                  `detail` is the fallback, not dead code: a day written before
                  the actions table existed, or by an older installed build, has
                  only the joined string. */}
              {l.actions.length > 0 ? (
                l.actions.map((action, i) => (
                  <Body key={`${l.key}-${i}`} tone="dim">
                    {action}
                  </Body>
                ))
              ) : l.detail ? (
                <Body tone="dim">{l.detail}</Body>
              ) : null}
            </View>
          ))}

          {/* A day with signals but no lever is a real state: you wrote
              something down without firing anything. Saying so is more use
              than a sheet that just looks half-empty. */}
          {detail.levers.length === 0 && <Body tone="mute">No lever logged.</Body>}

          {scalars.length > 0 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space[5] }}>
              {scalars.map((s) => (
                <View
                  key={s.kind}
                  style={{ flexDirection: "row", alignItems: "baseline", gap: space[1] }}
                >
                  <Mono style={{ color: color.ink, fontSize: size.sm }}>
                    {s.value}
                  </Mono>
                  <Mono style={{ color: color.inkMute, fontSize: size.xs }}>
                    {s.kind}
                  </Mono>
                </View>
              ))}
            </View>
          )}

          {notes.map((s) => (
            <Body key={`${s.kind}-note`} tone="dim">
              {s.detail}
            </Body>
          ))}
        </>
      )}
    </View>
  );
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/** "jul 29, 2026" — split as text, never parsed through `Date`, which shifts it. */
function longDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${MONTHS[Number(m) - 1]} ${Number(d)}, ${y}`;
}
