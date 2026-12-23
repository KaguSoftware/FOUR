import { useRouter } from "expo-router";
import { monthMotto, monthUptime } from "@four/core";
import { useEffect, useRef } from "react";
import { View } from "react-native";
import type { ViewInstance } from "react-native";

import { HelpButton } from "@/components/help-button";
import { useScreenHint } from "@/components/hint";
import { ProofView } from "@/components/proof-view";
import { Loading } from "@/components/states";
import { useStatus } from "@/lib/use-status";

/**
 * Proof — the wall.
 *
 * A screen full of cells, of which as many are lit as the fraction
 * of this month you have been up. **The message is made of the cells that
 * never light** — a stencil, with the earned ground filling in around it. At
 * nothing it is uniformly dark and says nothing. Half a month in, half of it
 * is readable.
 *
 * That inversion is the whole point, and it is what stops this being a poster.
 * The app never tells you to keep going; it gradually stops hiding the fact
 * that it would.
 *
 * Every number and every coordinate comes from `@four/core`, so the browser
 * draws the identical wall from the identical month.
 */
export default function ProofScreen() {
  const router = useRouter();
  const { status } = useStatus();
  const wallRef = useRef<ViewInstance>(null);
  const hint = useScreenHint("proof", status !== null);

  // The first visit plays the month going by, on the practice copy — the same
  // thing "?" opens. A hint card has nowhere to go on a screen the wall fills.
  // Closing it first marks it seen, so leaving the tutorial lands back here
  // with nothing else on top.
  const { on, close } = hint;
  useEffect(() => {
    if (!on) return;
    close();
    router.push({ pathname: "/practice", params: { tutorial: "proof" } });
  }, [on, close, router]);

  if (!status) return <Loading />;

  return (
    <View style={{ flex: 1 }}>
      <ProofView
        month={monthUptime(status.entries, status.today)}
        // Drawn from the pool, keyed on the calendar month — stable while it
        // is being earned, different the next time one starts.
        message={monthMotto(status.today)}
        wallRef={wallRef}
        headerRight={
          <HelpButton
            label="How proof works"
            onPress={() =>
              router.push({
                pathname: "/practice",
                params: { tutorial: "proof" },
              })
            }
          />
        }
      />
    </View>
  );
}
