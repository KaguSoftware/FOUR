import { Text, View } from "react-native";

import { androidMetrics, Label, Logo } from "@/components/ui";
import { color, radius, size, space } from "@/theme";

/**
 * The alert, verbatim. A lock-screen-shaped well carrying exactly what the
 * app would send after that many quiet days — the one place the ops register
 * appears in onboarding, because this is not copy ABOUT the product, it IS the
 * product's output, quoted. The tutorial's outage reuses it for the same
 * reason.
 */
export function AlertSpecimen({ days }: { days: number }) {
  return (
    <View
      accessible
      accessibilityLabel={`A sample notification from four: down ${days} days`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space[4],
        backgroundColor: color.surfaceHi,
        borderWidth: 1,
        borderColor: color.line,
        borderRadius: radius.lg,
        paddingVertical: space[4],
        paddingHorizontal: space[4],
      }}
    >
      <Logo width={26} />
      <View style={{ flex: 1, gap: 3 }}>
        <Label>four · now</Label>
        <Text
          style={{
            ...androidMetrics,
            fontFamily: "JetBrainsMono_400Regular",
            fontSize: size.base,
            lineHeight: size.base * 1.3,
            color: color.ink,
            fontVariant: ["tabular-nums"],
          }}
        >
          DOWN {days} DAYS
        </Text>
      </View>
    </View>
  );
}
