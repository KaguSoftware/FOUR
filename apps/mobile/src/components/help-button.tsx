import { Pressable } from "react-native";

import { Body } from "@/components/ui";
import { ripple } from "@/lib/press";
import { radius, size, TAP } from "@/theme";

/**
 * A "?" that explains the screen it is on.
 *
 * Static: no dot, no pulse, no count. It is there when someone looks for it,
 * and it never asks to be looked at.
 */
export function HelpButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      android_ripple={ripple()}
      style={({ pressed }) => ({
        width: TAP,
        height: TAP,
        // The row it sits in is as tall as the logo, and should stay so.
        marginVertical: -4,
        borderRadius: radius.md,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Body tone="mute" style={{ fontSize: size.base }}>
        ?
      </Body>
    </Pressable>
  );
}
