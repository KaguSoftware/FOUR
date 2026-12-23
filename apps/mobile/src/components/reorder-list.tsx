import {
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { View, type ViewInstance } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  scrollTo,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { HostedScrollView, ScrollHostContext, useScrollHost } from "./drag-scroll";
import { nudged, pickedUp } from "@/lib/haptics";

/**
 * A list of fixed-height rows where holding one lets you drag it somewhere else.
 *
 * Built the way the lever grid is (`lever-buttons.tsx`), and for the same
 * reasons: rows are placed by SLOT, absolutely, and rendered in a fixed order,
 * because moving the lifted view among its siblings ends the gesture; the
 * dragged row stays where it was picked up and only follows the finger; and
 * nothing a worklet reads is a ref — it calls a stable JS function instead.
 *
 * Dragging near the top or bottom edge scrolls, or a row could never travel
 * further than what is on screen. What scrolls is the list itself when it is
 * taller than `viewportH`; with a `viewportH` of `null` it shows every row, and
 * the page scrolls instead, if that page is a `DragScrollView`.
 *
 * Where the finger is comes from the row it picked up, never from the screen.
 * `absoluteY` counts from the top of the window and `measure` from the top of
 * the sheet or modal, so inside one of those the two do not agree.
 *
 * Rows must be exactly `rowH` tall: slots are computed, not measured.
 */

/**
 * How a row travels to its slot. Timing, not a spring: it arrives and stops.
 * The spring here overshot and wobbled on every swap and every drop.
 */
const SETTLE = { duration: 200, easing: Easing.out(Easing.cubic) } as const;
/** How near an edge, and how fast, it scrolls during a drag. */
const EDGE = 44;
const SPEED = 9;

type Ctx = {
  scrollY: SharedValue<number>;
  startScroll: SharedValue<number>;
  ty: SharedValue<number>;
  /** Where in the row the finger landed. */
  grab: SharedValue<number>;
  active: SharedValue<boolean>;
  startSlot: SharedValue<number>;
  lastTo: SharedValue<number>;
  count: SharedValue<number>;
};

export function ReorderList({
  ids,
  rowH,
  gap,
  viewportH,
  renderRow,
  onCommit,
  disabled = false,
  fades = false,
}: {
  /** The order to show, first to last. */
  ids: string[];
  rowH: number;
  gap: number;
  viewportH: number | null;
  renderRow: (id: string) => ReactNode;
  /** The order after a drag that moved something. */
  onCommit: (ids: string[]) => void;
  disabled?: boolean;
  /** Fade rows in and out, for a list that is edited while it is on screen. */
  fades?: boolean;
}) {
  const pitch = rowH + gap;
  const contentH = Math.max(0, ids.length * pitch - gap);
  const scrollable = viewportH !== null && contentH > viewportH;

  const [order, setOrder] = useState<string[]>(ids);
  const [dragId, setDragId] = useState<string | null>(null);
  const orderRef = useRef<string[]>(ids);
  const dragRef = useRef<string | null>(null);
  const idsRef = useRef(ids);
  const commitRef = useRef(onCommit);
  useEffect(() => {
    idsRef.current = ids;
    commitRef.current = onCommit;
  });
  const shown = dragId === null ? ids : order;

  // Mounted in an order that never changes, whatever order they are shown in,
  // so a new order only slides rows and never moves a native view.
  const mounted = useMemo(() => [...ids].sort(), [ids]);

  // What moves when a drag reaches an edge: this list, or the page it is on.
  const own = useScrollHost();
  const page = use(ScrollHostContext);
  const host = scrollable || !page ? own : page;
  // Taken apart here, because a worklet copies everything it closes over and
  // `host.content` holds a view, which cannot be copied.
  const { ref: scroller, y: scrollY, viewH, contentH: fullH, bottom } = host;
  const boxRef = useRef<ViewInstance>(null);
  /** Where the list starts inside what scrolls. Below 0 until it is known. */
  const listTop = useSharedValue(-1);
  const startScroll = useSharedValue(0);
  const ty = useSharedValue(0);
  const grab = useSharedValue(0);
  const active = useSharedValue(false);
  const startSlot = useSharedValue(0);
  const lastTo = useSharedValue(0);
  const count = useSharedValue(ids.length);
  // One object for the life of the list. Rebuilt per render, it rebuilt every
  // row's gesture on every swap, in the middle of the drag.
  const ctx = useMemo<Ctx>(
    () => ({
      scrollY,
      startScroll,
      ty,
      grab,
      active,
      startSlot,
      lastTo,
      count,
    }),
    [scrollY, startScroll, ty, grab, active, startSlot, lastTo, count],
  );
  useEffect(() => {
    count.set(ids.length);
  }, [ids.length, count]);

  const pickUp = useCallback((id: string) => {
    dragRef.current = id;
    orderRef.current = [...idsRef.current];
    setOrder(orderRef.current);
    setDragId(id);
    pickedUp();
    // Measured per drag: what is above the list on a page can change height.
    if (host === own) {
      listTop.set(0);
    } else if (boxRef.current && host.content.current) {
      boxRef.current.measureLayout(host.content.current, (_x, y) => {
        listTop.set(host.contentTop.get() + y);
      });
    }
  }, [host, own, listTop]);

  const hover = useCallback((to: number) => {
    const id = dragRef.current;
    if (id === null) return;
    const prev = orderRef.current;
    const from = prev.indexOf(id);
    if (from === -1 || from === to) return;
    const next = [...prev];
    next.splice(to, 0, next.splice(from, 1)[0]);
    orderRef.current = next;
    setOrder(next);
    nudged();
  }, []);

  const drop = useCallback(() => {
    const final = orderRef.current;
    dragRef.current = null;
    // Commit first, so `ids` already holds the new order by the time the list
    // goes back to showing it.
    const moved = final.some((id, i) => idsRef.current[i] !== id);
    if (moved) commitRef.current(final);
    setDragId(null);
  }, []);

  useFrameCallback(() => {
    if (!ctx.active.value) return;

    // Near an edge, scroll. The row follows by the distance scrolled, so it
    // stays under the finger.
    if (viewH.value > 0 && listTop.value >= 0) {
      const top = listTop.value;
      // The finger, from the top of the window. Scrolling does not move it.
      const at =
        top +
        ctx.startSlot.value * pitch +
        ctx.grab.value +
        ctx.ty.value -
        ctx.startScroll.value;
      const low = viewH.value - bottom;
      const now = ctx.scrollY.value;
      if (at < EDGE) {
        // No further than bringing the first row clear of the edge.
        const end = Math.max(0, top - EDGE);
        const step = SPEED * Math.min(1, (EDGE - at) / EDGE);
        if (now > end) scrollTo(scroller, 0, Math.max(end, now - step), false);
      } else if (at > low - EDGE) {
        const end = Math.min(
          fullH.value - viewH.value,
          top + count.value * pitch - gap + EDGE - low,
        );
        const step = SPEED * Math.min(1, (at - (low - EDGE)) / EDGE);
        if (now < end) scrollTo(scroller, 0, Math.min(end, now + step), false);
      }
    }

    const mid =
      ctx.startSlot.value * pitch +
      ctx.ty.value +
      (ctx.scrollY.value - ctx.startScroll.value) +
      rowH / 2;
    const to = Math.min(count.value - 1, Math.max(0, Math.floor(mid / pitch)));
    if (to !== ctx.lastTo.value) {
      ctx.lastTo.set(to);
      scheduleOnRN(hover, to);
    }
  });

  const content = (
    <View ref={boxRef} collapsable={false} style={{ height: contentH }}>
      {mounted.map((id) => (
        <Row
          key={id}
          id={id}
          index={shown.indexOf(id)}
          rowH={rowH}
          pitch={pitch}
          ctx={ctx}
          dragging={dragId === id}
          disabled={disabled}
          fades={fades}
          onPick={pickUp}
          onHover={hover}
          onDrop={drop}
        >
          {renderRow(id)}
        </Row>
      ))}
    </View>
  );

  if (!scrollable) return content;

  return (
    // `collapsable={false}` is what lets this scroll inside a formSheet on iOS.
    // react-native-screens takes any scroll view that is a DIRECT native child
    // of the sheet's content, sizes it to the whole sheet and puts it at the
    // top (`coerceChildScrollViewComponentSizeToSize`). React Native flattens
    // plain views away, background or not, so without this the list IS a direct
    // child, and is drawn over the header and the buttons.
    <View collapsable={false} style={{ height: viewportH }}>
      <HostedScrollView
        host={own}
        style={{ flex: 1 }}
        scrollEnabled={dragId === null}
        nestedScrollEnabled
        showsVerticalScrollIndicator
        indicatorStyle="white"
        // A sheet is not under a navigation bar. Left on, iOS shifts the rows
        // by an inset it invents for one.
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
      >
        {content}
      </HostedScrollView>
    </View>
  );
}

function Row({
  id,
  index,
  rowH,
  pitch,
  ctx,
  dragging,
  disabled,
  fades,
  onPick,
  onHover,
  onDrop,
  children,
}: {
  id: string;
  index: number;
  rowH: number;
  pitch: number;
  ctx: Ctx;
  dragging: boolean;
  disabled: boolean;
  fades: boolean;
  onPick: (id: string) => void;
  onHover: (to: number) => void;
  onDrop: () => void;
  children: ReactNode;
}) {
  const top = useSharedValue(index * pitch);
  const idx = useSharedValue(index);
  const drag = useSharedValue(0);
  const lift = useSharedValue(0);
  const off = useSharedValue(0);

  // The row being dragged does not follow the reordering — its slot changes as
  // it passes the others, and moving to it while ALSO carrying the finger's
  // movement counts that movement twice.
  useEffect(() => {
    idx.set(index);
    if (!dragging) top.set(withTiming(index * pitch, SETTLE));
  }, [index, dragging, pitch, idx, top]);

  const pan = usePanGesture({
    // A tap picks; only a deliberate hold lifts the row.
    activateAfterLongPress: 300,
    enabled: !disabled,
    onActivate: (e) => {
      "worklet";
      ctx.active.set(true);
      ctx.ty.set(0);
      ctx.grab.set(e.y);
      ctx.startScroll.set(ctx.scrollY.get());
      ctx.startSlot.set(idx.get());
      ctx.lastTo.set(idx.get());
      off.set(0);
      drag.set(1);
      lift.set(withTiming(1, { duration: 120 }));
      scheduleOnRN(onPick, id);
    },
    onUpdate: (e) => {
      "worklet";
      ctx.ty.set(e.translationY);
      // Work out where it would land on every move, not only on the list's
      // frame tick: this is the path the lever grid uses.
      const mid =
        ctx.startSlot.get() * pitch +
        e.translationY +
        (ctx.scrollY.get() - ctx.startScroll.get()) +
        rowH / 2;
      const to = Math.min(
        ctx.count.get() - 1,
        Math.max(0, Math.floor(mid / pitch)),
      );
      if (to !== ctx.lastTo.get()) {
        ctx.lastTo.set(to);
        scheduleOnRN(onHover, to);
      }
    },
    onDeactivate: () => {
      "worklet";
      // Hand over from "following the finger" to "resting in a slot" without
      // a jump: move the resting position to the new slot, and start the
      // offset at however far that is from where it is drawn.
      const shown =
        ctx.startSlot.get() * pitch +
        ctx.ty.get() +
        (ctx.scrollY.get() - ctx.startScroll.get());
      const slot = ctx.lastTo.get() * pitch;
      top.set(slot);
      off.set(shown - slot);
      off.set(withTiming(0, SETTLE));
      drag.set(0);
      lift.set(withTiming(0, { duration: 120 }));
      ctx.active.set(false);
      scheduleOnRN(onDrop);
    },
  });

  const animated = useAnimatedStyle(() => ({
    top: top.value,
    zIndex: drag.value > 0 || off.value !== 0 ? 10 : 0,
    transform: [
      {
        translateY:
          drag.value *
            (ctx.ty.value + ctx.scrollY.value - ctx.startScroll.value) +
          off.value,
      },
      { scale: 1 + lift.value * 0.03 },
    ],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        entering={fades ? FadeIn.duration(180) : undefined}
        exiting={fades ? FadeOut.duration(160) : undefined}
        style={[
          { position: "absolute", left: 0, right: 0, height: rowH },
          animated,
        ]}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  );
}
