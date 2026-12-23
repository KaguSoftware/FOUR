import { Linking, View } from "react-native";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";

import { Screen } from "@/components/screen";
import {
  ActionRow,
  Group,
  Note,
  RowRule,
  ValueRow,
} from "@/components/settings-ui";
import { Logo } from "@/components/ui";
import { devResetGuide, devSetGuideDay } from "@/lib/guide";
import { space } from "@/theme";

/**
 * The web app is the canonical home of the legal pages, so the app links
 * rather than embedding copies that would drift. Opened in the in-app browser
 * sheet — leaving the app entirely to read a paragraph is the "ported from a
 * website" tell in reverse.
 *
 * Both pages are pending on the web side; the rows exist now so the surface is
 * complete, and HANDOFF carries the pre-submission reminder that they must
 * resolve before review.
 */
const SITE = "https://personal-system-rho.vercel.app";
const SUPPORT = "parsaa.mansourii@gmail.com";

const open = (path: string) => WebBrowser.openBrowserAsync(`${SITE}${path}`);

export default function AboutScreen() {
  const router = useRouter();
  const version = Constants.expoConfig?.version ?? "—";

  return (
    <Screen underHeader>
      <View style={{ marginBottom: space[8] }}>
        <Logo width={72} />
        <Note style={{ paddingHorizontal: 0, marginTop: space[4] }}>
          Uptime monitoring for one body. A day is up if one small real thing
          got logged — the rest is derived.
        </Note>
      </View>

      <Group first>
        <ValueRow title="Version" value={version} />
        <RowRule />
        {/* The full tutorial. It runs on a practice copy in its own route, so
            it can open from anywhere; going home first means leaving it lands
            on the dashboard it was about. */}
        <ActionRow
          title="how four works"
          onPress={() => {
            router.navigate("/");
            router.push("/practice");
          }}
        />
      </Group>

      {/* Only in a development build or Expo Go: `__DEV__` is false in a
          release, and these rows are not drawn. They move the tutorial's own
          clock — nothing is logged and the real date is untouched — and then
          go home, where the hint that is due on that day appears. */}
      {__DEV__ && (
        <>
          <Group>
            <ActionRow
              title="Dev: pretend it's day 2 (mood hint)"
              onPress={() => {
                devSetGuideDay(2);
                router.navigate("/");
              }}
            />
            <RowRule />
            <ActionRow
              title="Dev: pretend it's day 3 (edit hint)"
              onPress={() => {
                devSetGuideDay(3);
                router.navigate("/");
              }}
            />
            <RowRule />
            <ActionRow
              title="Dev: reset all tutorials"
              onPress={() => {
                devResetGuide();
                router.navigate("/");
              }}
            />
          </Group>
          <Note>
            Dev only. Day 2 shows the mood hint, day 3 the edit hint, and the
            History and Proof tutorials play on their first visit.
          </Note>
        </>
      )}

      <Group>
        <ActionRow title="Privacy policy" onPress={() => open("/privacy")} />
        <RowRule />
        <ActionRow title="Terms of use" onPress={() => open("/terms")} />
        <RowRule />
        <ActionRow
          title="Support"
          onPress={() =>
            Linking.openURL(
              `mailto:${SUPPORT}?subject=four ${version}`,
            )
          }
        />
      </Group>
      <Note>Say what the screen did — it gets fixed faster.</Note>
    </Screen>
  );
}
