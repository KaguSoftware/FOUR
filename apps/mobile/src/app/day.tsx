import { useState } from "react";
import { ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { DayDetailView } from "@/components/day-detail";
import { cachedStatus } from "@/lib/use-status";
import { space } from "@/theme";
import { SheetHandle } from "@/components/sheet";

/**
 * What a day held.
 *
 * The grid says how much of a day fired; this says what it was. It is
 * deliberately READ-ONLY. Logging stays a thing you do on the day itself —
 * uptime, runs and outages are derived from the entries, so a screen that
 * could edit a past day would make every figure in the product retroactively
 * negotiable, and a record you can quietly fix is not a record.
 *
 * **The register matters more here than anywhere else.** A blank cell in the
 * grid can be read past; a sheet that opens and announces you did nothing
 * cannot. So an empty day states the fact and stops — no second person, no
 * encouragement, no "yet". The grid already makes the only judgement this
 * product makes about a day and does not repeat it in words.
 */
export default function DaySheet() {
  const insets = useSafeAreaInsets();
  const { date } = useLocalSearchParams<{ date: string }>();
  /**
   * Read once from the cache, deliberately NOT `useStatus()` — same reason as
   * the log sheet: iOS measures this sheet to size it, so fetching here would
   * mount it nearly empty, measure that, then resize as the data lands.
   */
  const [status] = useState(cachedStatus);

  if (!status || !date) return null;

  return (
    <ScrollView
      contentContainerStyle={{
        padding: space[5],
        paddingBottom: space[5] + insets.bottom,
        gap: space[4],
      }}
    >
      <SheetHandle />
      <DayDetailView status={status} date={date} />
    </ScrollView>
  );
}
