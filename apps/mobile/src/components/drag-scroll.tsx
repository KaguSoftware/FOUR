import {
  createContext,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { View, type ScrollViewProps, type ViewInstance } from "react-native";
import Animated, {
  useAnimatedRef,
  useAnimatedScrollHandler,
  useSharedValue,
  type AnimatedRef,
  type SharedValue,
} from "react-native-reanimated";

/** A scroll view that a `ReorderList` can scroll while a row is being dragged. */
export type ScrollHost = {
  ref: AnimatedRef<Animated.ScrollView>;
  /** How far it is scrolled, how tall its window is, and all it holds. */
  y: SharedValue<number>;
  viewH: SharedValue<number>;
  contentH: SharedValue<number>;
  /** Where `content` starts: below the scroll view's own top padding. */
  contentTop: SharedValue<number>;
  /** How much of the bottom is under a tab bar or the home indicator. */
  bottom: number;
  /** What a list measures its own position against. */
  content: RefObject<ViewInstance | null>;
};

/** The page a list sits on, for a list that does not scroll by itself. */
export const ScrollHostContext = createContext<ScrollHost | null>(null);

export function useScrollHost(bottom = 0): ScrollHost {
  const ref = useAnimatedRef<Animated.ScrollView>();
  const y = useSharedValue(0);
  const viewH = useSharedValue(0);
  const contentH = useSharedValue(0);
  const contentTop = useSharedValue(0);
  const content = useRef<ViewInstance>(null);
  return useMemo(
    () => ({ ref, y, viewH, contentH, contentTop, bottom, content }),
    [ref, y, viewH, contentH, contentTop, bottom],
  );
}

/** The scroll view itself, reporting to `host`. */
export function HostedScrollView({
  host,
  children,
  ...rest
}: Omit<ScrollViewProps, "ref" | "onScroll" | "onLayout"> & {
  host: ScrollHost;
  children: ReactNode;
}) {
  const { ref, content, y, viewH, contentH, contentTop } = host;
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      y.set(e.contentOffset.y);
    },
  });
  return (
    <Animated.ScrollView
      {...rest}
      ref={ref}
      onScroll={onScroll}
      scrollEventThrottle={16}
      onLayout={(e) => {
        viewH.set(e.nativeEvent.layout.height);
      }}
      onContentSizeChange={(_w, h) => {
        contentH.set(h);
      }}
    >
      <View
        ref={content}
        collapsable={false}
        onLayout={(e) => {
          contentTop.set(e.nativeEvent.layout.y);
        }}
      >
        {children}
      </View>
    </Animated.ScrollView>
  );
}

/**
 * A page that scrolls when a row of a `ReorderList` on it is dragged to its top
 * or bottom edge. Without it a row can only travel as far as what is on screen.
 */
export function DragScrollView({
  bottom,
  children,
  ...rest
}: Omit<ScrollViewProps, "ref" | "onScroll" | "onLayout"> & {
  bottom: number;
  children: ReactNode;
}) {
  const host = useScrollHost(bottom);
  return (
    <ScrollHostContext value={host}>
      <HostedScrollView {...rest} host={host}>
        {children}
      </HostedScrollView>
    </ScrollHostContext>
  );
}
