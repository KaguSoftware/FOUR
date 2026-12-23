import { Pressable, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ACTIVITY_ORDER_MODES } from "@four/core";

import { ORDER_COPY } from "@/components/order-button";
import { SheetHandle } from "@/components/sheet";
import { Body, Label } from "@/components/ui";
import { setActivityOrder, useActivityOrder } from "@/lib/activity-order";
import { leaveScreen } from "@/lib/back";
import { pressFill, ripple } from "@/lib/press";
import { cachedStatus } from "@/lib/use-status";
import { color, radius, size, space } from "@/theme";

/**
 * How one lever's activities are ordered. A sheet over whichever screen asked,
 * the log sheet or the activity editor; both read the stored order, so the rows
 * behind this have already moved by the time it closes.
 *
 * A route rather than a dropdown drawn inside the sheet: that covered the rows
 * it was about to change and had nowhere to go on a short sheet.
 */
export default function OrderSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { lever } = useLocalSearchParams<{ lever: string }>();
  const userId = cachedStatus()?.state.user_id;
  const order = useActivityOrder(userId, String(lever));

  return (
    <View
      style={{
        backgroundColor: color.surface,
        paddingHorizontal: space[5],
        paddingTop: space[5],
        paddingBottom: Math.max(insets.bottom, space[4]) + space[3],
      }}
    >
      <SheetHandle />
      <Label style={{ marginBottom: space[3] }}>order activities by</Label>

      <View accessibilityRole="radiogroup" style={{ gap: space[1] }}>
        {ACTIVITY_ORDER_MODES.map((mode) => {
          const on = mode === order.mode;
          const { label, detail } = ORDER_COPY[mode];
          return (
            <Pressable
              key={mode}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${label}, ${detail}`}
              onPress={() => {
                // The dragged order is kept, so "custom" brings it back.
                if (userId && !on) {
                  setActivityOrder(userId, String(lever), {
                    mode,
                    custom: order.custom,
                  });
                }
                leaveScreen(router);
              }}
              android_ripple={ripple()}
              style={({ pressed }) => ({
                height: 52,
                flexDirection: "row",
                alignItems: "center",
                gap: space[3],
                paddingHorizontal: space[4],
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: on ? color.lineHi : color.surface,
                backgroundColor: pressFill(
                  on ? color.surfaceHi : color.surface,
                  color.line,
                  pressed,
                ),
              })}
            >
              <Body tone={on ? "ink" : "dim"} style={{ flex: 1 }}>
                {label}
              </Body>
              <Body tone="mute" style={{ fontSize: size.xs }}>
                {detail}
              </Body>
              {/* The slot is held on every row, so the details line up. */}
              <View style={{ width: 18 }}>
                {on && (
                  <MaterialIcons name="check" size={18} color={color.ink} />
                )}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
