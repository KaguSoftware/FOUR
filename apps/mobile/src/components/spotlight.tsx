import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { Button, TextButton } from "@/components/button";
import { Body, Label } from "@/components/ui";
import { useReduceMotion } from "@/lib/reduce-motion";
import { color, radius, space } from "@/theme";

/**
 * The spotlight: everything dims except one real element, with a card.
 *
 * Used twice, by things that know nothing about each other: the tutorials on
 * the practice copy (`app/practice.tsx`) and the one-card hints on the real
 * app (`components/hint.tsx`). It knows about neither. It is told what to
 * light, what to say, and which controls the card carries.
 *
 * **Doing vs explaining is stated, not implied.** An explaining card has a
 * `next` button and a calm static ring, and a tap anywhere continues —
 * including on the lit element itself. A doing card gets a labelled pill
 * pointing into the hole and a ring that breathes with it; the element is
 * live, and the caller moves on when the action lands.
 *
 * The scrim is four plain views around a hole, not an SVG mask. The hole is
 * literally uncovered screen, which is what makes the doing steps work: there
 * is nothing to forward touches through, because there is nothing there.
 *
 * Motion: the spotlight flies on a spring, the overlay fades in and out, and
 * the pill and ring breathe as one object. Under reduce-motion all of it
 * collapses to static cues in place — the cue survives, the movement goes.
 */

type Rect = { x: number; y: number; w: number; h: number };

/**
 * `color.bg` at 0.78 over the content. The composite grounds this produces
 * are measured in `scripts/check-contrast.mjs` — change one, change both.
 */
const SCRIM = "rgba(13, 16, 19, 0.78)";
/** Breathing room between the element and the scrim edge. */
const HOLE_PAD = 6;
const RING_PAD = 6;
/** How far the ring breathes outward on a doing step. */
const PULSE = 4;
/** The pill block: pill + arrow + gap, reserved above the hole. */
const PILL_BLOCK = 38;
const CARD_GAP = space[3];
/** The spotlight's flight. Springy enough to feel alive, no visible bounce. */
const SPRING = { damping: 22, stiffness: 190, mass: 0.9 };

/**
 * When to look for the target again after a step starts, in ms.
 *
 * Once is not enough. The step before may have changed the layout (edit mode
 * adds a row, the recovery screen replaces the dashboard), a screen may have
 * mounted this frame, and the sample notification slides in. Measuring a few
 * times over the first moments lets the ring settle on where things end up,
 * and an unchanged measurement costs nothing.
 */
const MEASURE_AT = [0, 120, 320, 700];

const same = (a: Rect | null, b: Rect | null) =>
  a === b ||
  (!!a &&
    !!b &&
    Math.abs(a.x - b.x) < 1 &&
    Math.abs(a.y - b.y) < 1 &&
    Math.abs(a.w - b.w) < 1 &&
    Math.abs(a.h - b.h) < 1);

export function Spotlight({
  stepKey,
  target,
  scrollRef,
  measureKey,
  text,
  extra,
  cue,
  live = false,
  counter,
  nextLabel = "next",
  onNext,
  onScrim,
  onSkip,
  skipLabel = "skip this step",
  onBack,
  place,
  clearBottom = 0,
  say,
}: {
  /** Changes when the card does. Drives the flight and the announcement. */
  stepKey: string;
  /** The element to light, or null for a card on a plain scrim. */
  target: RefObject<ViewInstance | null> | null;
  /** Only for screens that scroll — targets are brought into view. */
  scrollRef?: RefObject<ScrollViewInstance | null>;
  /** Change it when the target moves or resizes without the step changing. */
  measureKey?: unknown;
  text: string;
  /** Drawn in the card above the text. */
  extra?: ReactNode;
  /** The pill's words. Present means this is a doing card. */
  cue?: string;
  /**
   * Leave the hole uncovered without a pill, so the lit element still works.
   * For a hint on the real app, where covering a lever would mean the first
   * tap on it did nothing.
   */
  live?: boolean;
  /** "part 2 / 8". */
  counter?: string;
  nextLabel?: string;
  /** Present puts a button on the card. */
  onNext?: () => void;
  /**
   * A tap on the dimmed screen. Defaults to `onNext`; a doing card that passes
   * neither swallows the tap, because the element is the control.
   */
  onScrim?: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  onBack?: () => void;
  /** Force the card's side when the default would cover the lesson. */
  place?: "above" | "below";
  /** Chrome at the bottom of the screen that a target must clear. */
  clearBottom?: number;
  /** What a screen reader is told to do, after the text. */
  say: string;
}) {
  const reduce = useReduceMotion();
  const [measured, setRect] = useState<Rect | null>(null);
  // No target is no hole, whatever was measured for the last one.
  const rect = target ? measured : null;
  const [frame, setFrame] = useState<{ w: number; h: number } | null>(null);
  const [cardH, setCardH] = useState(0);
  const overlayRef = useRef<ViewInstance>(null);

  const doing = !!cue;
  const open = doing || live;
  const onTap = onScrim ?? (doing ? undefined : onNext);

  /**
   * The scroll offset is OURS while the spotlight is up — the screen passes
   * `scrollEnabled={false}` — so a ref this writes is the truth, and there is
   * no listener to wire.
   */
  const scrollY = useRef(0);
  useEffect(() => {
    scrollY.current = 0;
    scrollRef?.current?.scrollTo({ y: 0, animated: false });
  }, [scrollRef]);

  /**
   * Where the hole goes. Window coordinates from `measureInWindow`, converted
   * into the overlay's own space by measuring the overlay the same way — the
   * overlay does not start at the window origin, least of all on Android
   * edge-to-edge.
   *
   * If the target sits under the chrome or above the top, scroll it clear and
   * measure once more. The second reading also says how far the scroll view
   * ACTUALLY moved: it stops at its own ends, and trusting the request would
   * leave `scrollY` wrong for every step after.
   */
  // Defined inside the effect that runs it, so it closes over the current
  // target and nothing has to be memoised by hand.
  useEffect(() => {
    if (!frame || !target) return;
    const measure = () => {
      const overlay = overlayRef.current;
      const node = target?.current;
      if (!overlay || !node) return;

      const read = (then: (r: Rect, height: number) => void) =>
        node.measureInWindow((x, y, w, h) => {
          overlay.measureInWindow((ox, oy, _ow, oh) => {
            if (!w || !h) return;
            then(
              {
                x: x - ox - HOLE_PAD,
                y: y - oy - HOLE_PAD,
                w: w + HOLE_PAD * 2,
                h: h + HOLE_PAD * 2,
              },
              oh,
            );
          });
        });

      const settle = (r: Rect) => setRect((prev) => (same(prev, r) ? prev : r));

      read((r, height) => {
        const bottomMax = height - clearBottom;
        const topMin = space[12];
        let dy = 0;
        if (r.y + r.h > bottomMax) dy = r.y + r.h - bottomMax + space[4];
        else if (r.y < topMin) dy = Math.max(-scrollY.current, r.y - topMin);
        // Never push the top of a tall target off the screen to show its end.
        if (dy > 0) dy = Math.min(dy, Math.max(0, r.y - topMin));

        const scroll = scrollRef?.current;
        if (Math.abs(dy) < 1 || !scroll) return settle(r);

        const from = scrollY.current;
        scroll.scrollTo({ y: from + dy, animated: false });
        requestAnimationFrame(() =>
          read((after) => {
            scrollY.current = from + (r.y - after.y);
            settle(after);
          }),
        );
      });
    };
    const timers = MEASURE_AT.map((ms) => setTimeout(measure, ms));
    return () => timers.forEach(clearTimeout);
  }, [frame, target, scrollRef, clearBottom, stepKey, measureKey]);

  // The hole, animated. Rect state drives four shared values so the spotlight
  // FLIES between targets on a spring instead of cutting; reduce-motion
  // assigns directly (the ring is the cue and it stays), and the first
  // placement never flies in from nowhere.
  const placed = useRef(false);
  const hx = useSharedValue(0);
  const hy = useSharedValue(0);
  const hw = useSharedValue(0);
  const hh = useSharedValue(0);
  useEffect(() => {
    if (!frame) return;
    // No target: a zero-size hole mid-screen, i.e. a full scrim.
    const t = rect ?? { x: frame.w / 2, y: frame.h * 0.35, w: 0, h: 0 };
    const jump = reduce || !placed.current;
    const to = (v: number) => (jump ? v : withSpring(v, SPRING));
    hx.value = to(t.x);
    hy.value = to(t.y);
    hw.value = to(t.w);
    hh.value = to(t.h);
    if (rect) placed.current = true;
  }, [rect, frame, reduce, hx, hy, hw, hh]);

  // A doing step's ring and pill breathe together, from one value. Under
  // reduce-motion it never starts — the static ring is thickened instead.
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (doing && !reduce) {
      pulse.value = withRepeat(
        withTiming(1, { duration: 800, easing: Easing.inOut(Easing.quad) }),
        -1,
        true,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = 0;
    }
    return () => cancelAnimation(pulse);
  }, [doing, reduce, pulse]);

  const topStyle = useAnimatedStyle(() => ({ height: Math.max(0, hy.value) }));
  const bottomStyle = useAnimatedStyle(() => ({ top: hy.value + hh.value }));
  const leftStyle = useAnimatedStyle(() => ({
    top: hy.value,
    height: Math.max(0, hh.value),
    width: Math.max(0, hx.value),
  }));
  const rightStyle = useAnimatedStyle(() => ({
    top: hy.value,
    height: Math.max(0, hh.value),
    left: hx.value + hw.value,
  }));
  const holeStyle = useAnimatedStyle(() => ({
    left: hx.value,
    top: hy.value,
    width: Math.max(0, hw.value),
    height: Math.max(0, hh.value),
  }));
  const ringWidth = doing && reduce ? 3 : 2;
  const ringStyle = useAnimatedStyle(() => {
    const pad = RING_PAD + pulse.value * PULSE;
    return {
      left: hx.value - pad,
      top: hy.value - pad,
      width: Math.max(0, hw.value + pad * 2),
      height: Math.max(0, hh.value + pad * 2),
      opacity: hw.value > 0 ? 1 : 0,
    };
  });
  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (pulse.value - 0.5) * 6 }],
  }));

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      [counter, text, say].filter(Boolean).join(". "),
    );
    // The text is in the list because a doing card rewrites itself as the
    // action progresses, and each new line is the feedback.
  }, [stepKey, counter, text, say]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setFrame((prev) =>
      prev && Math.abs(prev.w - width) < 1 && Math.abs(prev.h - height) < 1
        ? prev
        : { w: width, h: height },
    );
  };

  /**
   * Where a tap on the dimmed screen continues, ONE of the four rects says so
   * to a screen reader: four identical "next" stops in a row is noise, not
   * access. Where the card has a button, none of them do.
   */
  const scrim = (animated: object, speak = false) => {
    const spoken = speak && !!onTap && !onNext;
    return (
      <Animated.View
        style={[styles.scrim, animated]}
        accessibilityElementsHidden={!spoken}
        importantForAccessibility={spoken ? "auto" : "no-hide-descendants"}
      >
        <Pressable
          style={{ flex: 1 }}
          onPress={onTap ?? noop}
          accessibilityRole={spoken ? "button" : undefined}
          accessibilityLabel={spoken ? "dismiss" : undefined}
        />
      </Animated.View>
    );
  };

  /**
   * Which side of the hole the card goes.
   *
   * Away from the nearer edge by default, so it stays off the tab bar when the
   * levers are lit; on the other side if it does not fit there; and laid over
   * the hole's lower edge when it fits on neither — a hole that tall is a
   * calendar or a wall, and losing its last row beats a card off the screen.
   */
  const cardPlace = () => {
    if (!rect || !frame) return null;
    const pill = doing ? PILL_BLOCK : 0;
    const roomAbove = rect.y - RING_PAD - CARD_GAP - pill - space[2];
    const below = rect.y + rect.h + RING_PAD + CARD_GAP;
    const roomBelow = frame.h - clearBottom - below;
    const preferAbove = place
      ? place === "above"
      : rect.y + rect.h / 2 > frame.h / 2;
    const above = {
      bottom: frame.h - rect.y + RING_PAD + CARD_GAP + pill,
    };
    const [first, second] = preferAbove
      ? ([
          [roomAbove, above],
          [roomBelow, { top: below }],
        ] as const)
      : ([
          [roomBelow, { top: below }],
          [roomAbove, above],
        ] as const);
    if (first[0] >= cardH) return first[1];
    if (second[0] >= cardH) return second[1];
    return { bottom: Math.max(clearBottom, space[4]) };
  };

  const at = cardPlace();
  const card = (
    <Animated.View
      key={stepKey}
      entering={reduce ? undefined : FadeInDown.duration(200)}
      onLayout={(e) => {
        const h = Math.round(e.nativeEvent.layout.height);
        setCardH((prev) => (Math.abs(prev - h) < 1 ? prev : h));
      }}
      style={styles.card}
    >
      {extra}
      <Body tone="ink">{text}</Body>
      <View style={styles.cardRow}>
        <View style={styles.cardSide}>
          {onBack && (
            <TextButton title="back" onPress={onBack} align="start" />
          )}
          {!!counter && <Label>{counter}</Label>}
        </View>
        <View style={styles.cardSide}>
          {onSkip && (
            <TextButton title={skipLabel} onPress={onSkip} align="start" />
          )}
          {onNext && <Button title={nextLabel} onPress={onNext} />}
        </View>
      </View>
    </Animated.View>
  );

  return (
    <Animated.View
      ref={overlayRef}
      collapsable={false}
      pointerEvents="box-none"
      entering={reduce ? undefined : FadeIn.duration(250)}
      exiting={reduce ? undefined : FadeOut.duration(200)}
      style={StyleSheet.absoluteFill}
      onLayout={onLayout}
    >
      {scrim([styles.top, topStyle])}
      {scrim([styles.bottom, bottomStyle], true)}
      {scrim([styles.left, leftStyle])}
      {scrim([styles.right, rightStyle])}

      {/* Tap-anywhere includes the hole — except where it is live and must
          stay uncovered. */}
      {!open && rect && (
        <Animated.View style={[styles.hole, holeStyle]}>
          <Pressable
            style={{ flex: 1 }}
            onPress={onTap ?? noop}
            accessible={false}
          />
        </Animated.View>
      )}

      <Animated.View
        pointerEvents="none"
        style={[styles.ring, { borderWidth: ringWidth }, ringStyle]}
      />

      {doing && rect && (
        <Animated.View
          pointerEvents="none"
          // The card says the same thing, and says it once.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.pillSlot,
            {
              top: rect.y - RING_PAD - PILL_BLOCK,
              // Centred on the target rather than the screen, so it points at
              // a single cell as well as it does at a full-width block.
              left: rect.x + rect.w / 2 - 80,
            },
            pillStyle,
          ]}
        >
          <View style={styles.pill}>
            <Label style={{ color: color.bg }} numberOfLines={1}>
              {cue}
            </Label>
          </View>
          <View style={styles.pillArrow} />
        </Animated.View>
      )}

      {frame &&
        (at ? (
          <View pointerEvents="box-none" style={[styles.cardSlot, at]}>
            {card}
          </View>
        ) : (
          // No target, or one not measured yet. Invisible in the second case:
          // its height is needed to place it, and it must not flash in the
          // middle on its way there.
          <View
            pointerEvents="box-none"
            style={[styles.cardCenter, target !== null && { opacity: 0 }]}
          >
            {card}
          </View>
        ))}
    </Animated.View>
  );
}

const noop = () => {};

const styles = StyleSheet.create({
  scrim: { position: "absolute", backgroundColor: SCRIM },
  top: { left: 0, right: 0, top: 0 },
  bottom: { left: 0, right: 0, bottom: 0 },
  left: { left: 0 },
  right: { right: 0 },
  hole: { position: "absolute" },
  ring: {
    position: "absolute",
    borderColor: color.ink,
    borderRadius: radius.md,
  },
  pillSlot: { position: "absolute", width: 160, alignItems: "center" },
  pill: {
    backgroundColor: color.ink,
    borderRadius: 999,
    paddingHorizontal: space[3],
    paddingVertical: 6,
  },
  pillArrow: {
    width: 0,
    height: 0,
    marginTop: 2,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: 6,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: color.ink,
  },
  cardSlot: { position: "absolute", left: space[5], right: space[5] },
  cardCenter: {
    ...StyleSheet.absoluteFill,
    justifyContent: "center",
    paddingHorizontal: space[5],
  },
  card: {
    backgroundColor: color.surfaceHi,
    borderWidth: 1,
    borderColor: color.lineHi,
    borderRadius: radius.lg,
    padding: space[4],
  },
  cardRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: space[2],
  },
  cardSide: { flexDirection: "row", alignItems: "center", gap: space[5] },
});
