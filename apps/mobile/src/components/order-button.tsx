import { Pressable } from "react-native";
import { useRouter } from "expo-router";
import { type ActivityOrderMode } from "@four/core";

import { Body } from "./ui";
import { size } from "@/theme";

/** What each order is called, and what it does, wherever one is named. */
export const ORDER_COPY: Record<
  ActivityOrderMode,
  { label: string; detail: string }
> = {
  custom: { label: "Custom", detail: "hold and drag" },
  az: { label: "A–Z", detail: "alphabetical" },
  za: { label: "Z–A", detail: "alphabetical, reversed" },
  used: { label: "Most used", detail: "most done first" },
  recent: { label: "Recently done", detail: "last done first" },
  newest: { label: "Newest", detail: "last added first" },
};

/**
 * "order: custom ▾" — says how a lever's activities are ordered, and opens the
 * sheet that changes it (`app/order.tsx`). On the log sheet and on the activity
 * editor, which read the same stored order.
 */
export function OrderButton({
  lever,
  mode,
  disabled = false,
}: {
  lever: string;
  mode: ActivityOrderMode;
  disabled?: boolean;
}) {
  const router = useRouter();
  const label = ORDER_COPY[mode].label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Order: ${label}. Tap to change`}
      disabled={disabled}
      hitSlop={10}
      onPress={() => router.push({ pathname: "/order", params: { lever } })}
      style={({ pressed }) => ({
        alignSelf: "flex-end",
        height: 28,
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Body tone="mute" style={{ fontSize: size.xs }}>
        order: {label.toLowerCase()} ▾
      </Body>
    </Pressable>
  );
}
