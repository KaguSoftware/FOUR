import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { TOPIC_MENU } from "@four/core";

import { SheetHandle } from "@/components/sheet";
import { Body, Label } from "@/components/ui";
import { pressFillFlat, ripple } from "@/lib/press";
import { color, radius, space, TAP } from "@/theme";

/**
 * The dashboard's "?": short topics, each a few seconds on the practice copy.
 *
 * Replaces itself rather than pushing over itself, as the log sheet does on
 * its way to the activity editor — finishing a topic should land back on the
 * dashboard, not on this list.
 */
export default function TopicsSheet() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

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
      <Label style={{ marginBottom: space[2] }}>how it works</Label>
      {TOPIC_MENU.map((topic) => (
        <Pressable
          key={topic.id}
          accessibilityRole="button"
          onPress={() =>
            router.replace({
              pathname: "/practice",
              params: { tutorial: topic.id },
            })
          }
          android_ripple={ripple()}
          style={({ pressed }) => ({
            minHeight: TAP,
            justifyContent: "center",
            paddingHorizontal: space[3],
            marginHorizontal: -space[3],
            borderRadius: radius.md,
            backgroundColor: pressFillFlat(color.surfaceHi, pressed),
          })}
        >
          <Body tone="ink">{topic.title}</Body>
        </Pressable>
      ))}
    </View>
  );
}
