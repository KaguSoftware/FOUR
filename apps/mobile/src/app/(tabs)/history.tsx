import { useRef } from "react";
import {
  View,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import { useRouter } from "expo-router";
import { monthsBetween } from "@four/core";

import { HelpButton } from "@/components/help-button";
import { HistoryView } from "@/components/history-view";
import { Hint, useScreenHint } from "@/components/hint";
import { Loading } from "@/components/states";
import { useStatus } from "@/lib/use-status";

/** The History tab. What it draws, and why, is in `HistoryView`. */
export default function HistoryScreen() {
  const router = useRouter();
  const { status } = useStatus();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const monthsRef = useRef<ViewInstance>(null);

  // "Swipe back in time" needs somewhere to swipe to. Same earliest-date rule
  // the pager itself uses.
  const earliest = status?.entries.reduce(
    (min, e) => (e.logged_for < min ? e.logged_for : min),
    status.today,
  );
  const hint = useScreenHint(
    "history",
    !!status && monthsBetween(earliest ?? status.today, status.today).length > 1,
  );

  if (!status) return <Loading />;

  return (
    <View style={{ flex: 1 }}>
      <HistoryView
        status={status}
        scrollRef={scrollRef}
        scrollEnabled={!hint.on}
        monthsRef={monthsRef}
        onDay={(date) => {
          if (hint.on) hint.close();
          router.push({ pathname: "/day", params: { date } });
        }}
        onMonth={() => hint.on && hint.close()}
        onOutage={(start) =>
          router.push({ pathname: "/outage", params: { start } })
        }
        headerRight={
          <HelpButton
            label="How history works"
            onPress={() =>
              router.push({
                pathname: "/practice",
                params: { tutorial: "history" },
              })
            }
          />
        }
      />
      {hint.on && (
        <Hint
          id="history"
          target={monthsRef}
          scrollRef={scrollRef}
          onClose={hint.close}
        />
      )}
    </View>
  );
}
