import type { ReactNode, RefObject } from "react";
import {
  Pressable,
  ScrollView,
  View,
  type ScrollViewInstance,
  type ScrollViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { DragScrollView } from "./drag-scroll";
import { Logo } from "./ui";
import { bottomInset, color, space } from "@/theme";

/**
 * Every tab screen's frame, and the one place the system chrome is accounted
 * for.
 *
 * **The bottom** clears `TAB_BAR` plus the home indicator. Anything less leaves
 * the last element of the screen under translucent glass: visible, and not
 * tappable.
 *
 * **The top.** `contentInsetAdjustmentBehavior` defaults to `"automatic"`, so
 * UIKit computes its own safe-area inset for a scroll view inside a tab
 * controller and applies it AFTER first layout — on top of `insets.top`. Two
 * sources of truth for one number, one of them a frame late, is a twitch on
 * every tab switch. `"never"` hands the whole question to JS, where it is
 * written down.
 *
 * The scrim is the other half of the top: with `headerShown: false` on every
 * route there is no navigation bar behind the status bar, so scrolled content
 * would run under the clock. It is a solid fill rather than a fade — `DESIGN.md`
 * rules out shadows, `expo-linear-gradient` is not a dependency, and a hard
 * edge is the more honest read for an instrument panel anyway.
 */
export function Screen({
  children,
  headerRight,
  refreshControl,
  wordmark = true,
  underHeader = false,
  dragScroll = false,
  scrollRef,
  scrollEnabled = true,
  onPressAway,
}: {
  children: ReactNode;
  /** Sits on the wordmark's baseline — the up/degraded label on Status. */
  headerRight?: ReactNode;
  refreshControl?: ScrollViewProps["refreshControl"];
  /** Off for surfaces that own their whole header, like the takeover. */
  wordmark?: boolean;
  /**
   * For a screen that has to drive or measure its own scroll — the spotlight
   * scrolls its targets into view and needs the handle.
   */
  scrollRef?: RefObject<ScrollViewInstance | null>;
  /**
   * Off while the spotlight is up: it owns the offset (so a ref it writes is
   * the truth without a scroll listener), and a disabled ScrollView also
   * stops pull-to-refresh from firing under a scrim.
   */
  scrollEnabled?: boolean;
  /**
   * A tap on anything that does not handle it. Edit mode ends this way.
   *
   * Pass it always or never: it decides whether the content is wrapped, and
   * toggling that would remount the whole screen.
   */
  onPressAway?: () => void;
  /**
   * For a screen pushed onto a native stack that shows a header.
   *
   * The header is opaque, so react-native-screens already lays the content out
   * below it — the top inset is spoken for, and adding it again would leave a
   * band of empty page. The scrim goes too: there is real chrome up there now,
   * which is what the scrim was standing in for.
   */
  underHeader?: boolean;
  /**
   * For a screen with a list whose rows are dragged: the page scrolls when one
   * reaches its edge. Fixed for the life of the screen, and not with
   * `scrollRef`, which this replaces.
   */
  dragScroll?: boolean;
}) {
  const insets = useSafeAreaInsets();

  const content = (
    <>
      {wordmark && !underHeader && (
        <View
          style={{
            flexDirection: "row",
            // The logo is an image — no baseline to align, so centre.
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: space[8],
          }}
        >
          <Logo width={40} />
          {headerRight}
        </View>
      )}
      {children}
    </>
  );

  const scroll = {
    scrollEnabled,
    style: { flex: 1 },
    contentInsetAdjustmentBehavior: "never",
    contentContainerStyle: {
      flexGrow: 1,
      paddingTop: underHeader ? space[5] : insets.top + space[4],
      paddingHorizontal: space[5],
      // The system inset AND the bar. `insets.bottom` alone clears the
      // home indicator and leaves everything under the tab bar.
      paddingBottom: bottomInset(insets.bottom) + space[8],
    },
    refreshControl,
    keyboardShouldPersistTaps: "handled",
  } as const;

  const body = onPressAway ? (
    // `accessible={false}`, or the whole screen becomes one element to a
    // screen reader.
    <Pressable accessible={false} onPress={onPressAway} style={{ flexGrow: 1 }}>
      {content}
    </Pressable>
  ) : (
    content
  );

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      {dragScroll ? (
        <DragScrollView {...scroll} bottom={bottomInset(insets.bottom)}>
          {body}
        </DragScrollView>
      ) : (
        <ScrollView ref={scrollRef} {...scroll}>
          {body}
        </ScrollView>
      )}

      {/* Painted after the ScrollView so it sits above it. Exactly the inset —
          the wordmark's own top padding provides the breathing room below.
          Omitted under a native header, which is real chrome doing the same
          job properly. */}
      {!underHeader && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: insets.top,
            backgroundColor: color.bg,
          }}
        />
      )}
    </View>
  );
}

/**
 * The same frame, for a screen that must NOT scroll.
 *
 * `Screen` is a `ScrollView`, which is right for every surface that is a list
 * of things. The pixel wall is the opposite: it is sized to the space it is
 * given and has to fit it exactly, because a wall you can scroll is a wall
 * whose message is cropped, and one that is 20pt taller than the viewport
 * bounces on every touch for no reason.
 *
 * It carries the identical insets — including `TAB_BAR`, which is the trap.
 * `insets.bottom` alone clears the home indicator and leaves the content under
 * translucent glass: visible and unreachable. That has been a real bug on this
 * project four times.
 *
 * Children get a `flex: 1` box, so measuring with `onLayout` gives the real
 * space available rather than the screen's full height.
 */
export function Frame({
  children,
  headerRight,
  wordmark = true,
}: {
  children: ReactNode;
  headerRight?: ReactNode;
  wordmark?: boolean;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: color.bg,
        paddingTop: insets.top + space[4],
        paddingHorizontal: space[5],
        paddingBottom: bottomInset(insets.bottom) + space[4],
      }}
    >
      {wordmark && (
        <View
          style={{
            flexDirection: "row",
            // The logo is an image — no baseline to align, so centre.
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: space[5],
          }}
        >
          <Logo width={40} />
          {headerRight}
        </View>
      )}
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

/**
 * The same bottom allowance, for a surface that owns its own ScrollView.
 *
 * The takeover needs its own layout — no wordmark, its own top padding — but it
 * is still a tab-hosted screen and still has a bar over its last element.
 */
export function useTabBarInset(): number {
  const insets = useSafeAreaInsets();
  return bottomInset(insets.bottom);
}
