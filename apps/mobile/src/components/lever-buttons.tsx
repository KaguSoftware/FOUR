import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Pressable, Text, View, type ViewInstance } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { MAX_LEVERS } from "@four/core";
import { Button } from "./button";
import { androidMetrics } from "./ui";
import { committed, nudged, pickedUp } from "@/lib/haptics";
import { pressFill, pressFillFlat, ripple } from "@/lib/press";
import { useReduceMotion } from "@/lib/reduce-motion";
import { color, radius, size, LEVER_HEIGHT, TAP } from "@/theme";
import type { LeverRow } from "@/lib/status";

/**
 * The levers. The thing you open the app to press.
 *
 * Custom rather than a platform control, on purpose: no OS ships a 64pt
 * two-state commit button, and this is the product. Everything *around* it is
 * native.
 *
 * **One tap logs the day.** No confirmation, no toast, no extra screen. The
 * detail sheet is optional and always has been. Any pattern that adds a step
 * has raised the bar this product exists to keep low. Everything else is behind
 * a long press for exactly that reason — a tap must never become ambiguous
 * about whether it logged.
 *
 * **Holding any lever enters edit mode**, the way a phone's home screen does:
 * every lever wobbles and carries a "+" for its activities, dragging reorders,
 * and the trash archives. The hold that enters it is the same hold that starts
 * a drag, so keeping the finger down simply carries on. Three rules keep the
 * mode from touching the logging path:
 *
 *   - Entering never logs. `editing` is set on the hold, before the finger
 *     lifts, and a press while it is set does nothing.
 *   - **A tap on a lever's body in edit mode renames it** — never logs, and
 *     never exits. Exiting would make the NEXT tap log, and two identical taps
 *     with different meanings is the ambiguity this file exists to avoid.
 *     "done" and a tap outside are the ways out, as on a home screen. The
 *     finger that entered the mode lifts just after, and that lift is ignored
 *     (`droppedAt`) or every hold would open the rename.
 *   - The mode is controlled by the screen, because tapping outside, Android's
 *     Back and the app going away all have to end it.
 *
 * **The layout is a fixed two-column grid**, with the odd lever in a half-width
 * cell. A lone lever stretching to full width cannot survive drag-to-reorder:
 * dragging into a slot would resize both the thing being dragged and the thing
 * it displaced, mid-gesture.
 */

const GAP = 8;
const SPRING = { damping: 20, stiffness: 220 } as const;

/**
 * Haptics off the UI thread. `scheduleOnRN` needs a plain JS function to call.
 *
 * Three distinct meanings, not two — picking a lever up and logging one used
 * to fire the same impact. `lib/haptics` maps each to the right constant on
 * each platform; on Android those are real `HapticFeedbackConstants` rather
 * than a raw vibration.
 */
const tapFeedback = () => committed();
const pickUpFeedback = () => pickedUp();
const nudgeFeedback = () => nudged();

/**
 * How an archived lever leaves.
 *
 * A hand-built layout animation rather than one of Reanimated's presets,
 * because the cells are absolutely positioned: `FadeOut` would leave the button
 * hanging in place at zero opacity while its neighbours had already sprung into
 * the gap. This shrinks it toward its own centre as it goes, which is what
 * makes the reflow read as one movement instead of two.
 *
 * Deliberately not a fling toward the trash. The trash is where you DROP it;
 * by the time this runs the decision is made and confirmed, and a second piece
 * of theatre after a confirmation dialog is one too many.
 */
function collapse(values: { currentHeight: number; currentWidth: number }) {
  "worklet";
  return {
    initialValues: { opacity: 1, transform: [{ scale: 1 }] },
    animations: {
      opacity: withTiming(0, { duration: 160, easing: Easing.out(Easing.quad) }),
      transform: [
        { scale: withTiming(0.86, { duration: 220, easing: Easing.out(Easing.cubic) }) },
      ],
    },
  };
}

/**
 * The wobble: how far, and how long one swing takes.
 *
 * Each slot swings at its own pace from its own starting angle, so no two
 * levers ever fall into step. In step it reads as the whole grid rocking.
 */
const WOBBLE_DEG = 1.4;
const WOBBLE_MS = [132, 151, 141, 163];
const WOBBLE_FROM = [-1, 0.5, 1, -0.4];

/** The "+" as drawn. Its touch target is `TAP`, inside the lever. */
const BADGE = 22;

/** Where slot `i` sits, in a two-column grid of `height`-tall cells. */
const slotAt = (i: number, cellW: number, height: number) => ({
  x: (i % 2) * (cellW + GAP),
  y: Math.floor(i / 2) * (height + GAP),
});

export function LeverButtons({
  levers,
  todayLevers,
  onPress,
  marks,
  onRename,
  onAdd,
  onReorder,
  onArchive,
  editing = false,
  onEditingChange,
  onAddActivity,
  onDragChange,
  badgeRef,
  compact = false,
}: {
  levers: LeverRow[];
  todayLevers: string[];
  onPress: (lever: LeverRow) => void;
  /**
   * Per lever key, one flag per activity: done today or not. A lever with
   * activities draws one short line per two of them, each half lit when its
   * activity was done.
   */
  marks?: Record<string, boolean[]>;
  /** Tapping a lever's body while in edit mode: rename it. */
  onRename?: (lever: LeverRow) => void;
  /** Offered while under the ceiling. Omitted on the takeover. */
  onAdd?: () => void;
  /** New order, first to last. Omitted where dragging makes no sense. */
  onReorder?: (ids: string[]) => void;
  /** Dropping on the trash. Archives — the product never deletes a lever. */
  onArchive?: (lever: LeverRow) => void;
  editing?: boolean;
  /** Omitted where there is nothing to edit. Enables the hold. */
  onEditingChange?: (editing: boolean) => void;
  /** The "+" on a lever. */
  onAddActivity?: (lever: LeverRow) => void;
  /** A lever was picked up or put down. */
  onDragChange?: (dragging: boolean) => void;
  /** The first lever's "+", for the tutorial to point at. */
  badgeRef?: RefObject<ViewInstance | null>;
  compact?: boolean;
}) {
  const canAdd = onAdd && levers.length < MAX_LEVERS;
  // With one lever there is no order and the last one cannot be archived, but
  // holding it still enters edit mode, where its "+" is.
  const draggable = !!onReorder && levers.length > 1;
  const holdable = !!onEditingChange;
  /** "done" takes the slot the add button had, if there is one. */
  const doneInSlot = editing && levers.length < MAX_LEVERS;
  const doneBelow = editing && !doneInSlot;

  const [width, setWidth] = useState(0);
  // The order being shown right now. Non-null only while a drag is in flight
  // or its write is still settling.
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  // The gesture callbacks must not close over `order` — the parent re-renders
  // on every slot change, and reading a stale copy on drop would persist the
  // order from one nudge ago. So the ref is written with the state, by
  // `putOrder`, and read by `hover` and `drop`. It can lag behind a clear
  // below, which is harmless: it is only read during a drag, and `pickUp`
  // sets it first.
  const orderRef = useRef<string[] | null>(null);
  const putOrder = useCallback((next: string[] | null) => {
    orderRef.current = next;
    setOrder(next);
  }, []);

  // Clear the optimistic order only when a NEW lever list actually arrives.
  //
  // Clearing it on drop instead would snap the grid back to the server's order
  // for the length of the round trip, flashing the old arrangement after every
  // successful reorder.
  const [synced, setSynced] = useState(levers);
  if (levers !== synced) {
    setSynced(levers);
    if (dragging === null) setOrder(null);
  }

  const shown = useMemo(() => {
    if (!order) return levers;
    const byId = new Map(levers.map((l) => [l.id, l]));
    const mapped = order.map((id) => byId.get(id)).filter((l) => !!l);
    // If the list changed under the drag, the local order is no longer a
    // description of anything. Fall back rather than render a partial grid.
    return mapped.length === levers.length ? mapped : levers;
  }, [order, levers]);

  const height = compact ? TAP : LEVER_HEIGHT;
  const cellW = width > 0 ? (width - GAP) / 2 : 0;

  // Includes the add button — it occupies a slot, so it decides how tall the
  // grid is. Getting this wrong puts the trash zone's top edge inside the grid.
  const cells = shown.length + (canAdd || doneInSlot ? 1 : 0);
  const rows = Math.max(1, Math.ceil(cells / 2));
  const gridH = rows * height + (rows - 1) * GAP;

  const pickUp = (id: string) => {
    onEditingChange?.(true);
    if (!draggable) return;
    putOrder(shown.map((l) => l.id));
    setDragging(id);
    onDragChange?.(true);
  };

  /** One place along, for a screen reader, where a drag is hard to make. */
  const move = (id: string, by: number) => {
    const next = shown.map((l) => l.id);
    const from = next.indexOf(id);
    const to = from + by;
    if (from === -1 || to < 0 || to >= next.length) return;
    next.splice(to, 0, next.splice(from, 1)[0]);
    putOrder(next);
    onReorder?.(next);
  };

  const hover = useCallback(
    (id: string, to: number) => {
      const prev = orderRef.current;
      if (!prev) return;
      const from = prev.indexOf(id);
      if (from === -1 || to === from || to >= prev.length) return;
      const next = [...prev];
      next.splice(to, 0, next.splice(from, 1)[0]);
      nudgeFeedback();
      putOrder(next);
    },
    [putOrder],
  );

  const drop = (lever: LeverRow, overTrash: boolean) => {
    if (!draggable) return;
    const final = orderRef.current;
    setDragging(null);
    onDragChange?.(false);

    if (overTrash && onArchive) {
      putOrder(null);
      onArchive(lever);
      return;
    }
    if (!final) return;

    // Only write when it actually moved. A long press that goes nowhere
    // should not spend a round trip, and should not clear the local order.
    const unchanged =
      final.length === levers.length &&
      final.every((id, i) => levers[i]?.id === id);
    if (unchanged) {
      putOrder(null);
      return;
    }
    onReorder?.(final);
  };

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {/* Above the footer, so a lever dragged onto the trash covers it rather
          than sliding underneath its label. */}
      <View style={{ height: gridH, zIndex: 1 }}>
        {cellW > 0 &&
          // **Mapped over `levers`, not `shown`, and that is load-bearing.** The
          // order on screen is the SLOT each one is given; the order they are
          // rendered in stays put for the length of a drag. Rendering them in
          // the dragged order moved the lifted view among its siblings on the
          // first swap, which takes it out from under the finger and ends the
          // gesture there — so a lever could only ever travel one place.
          levers.map((lever) => {
            const i = shown.indexOf(lever);
            return (
            <LeverCell
              key={lever.id}
              lever={lever}
              slot={slotAt(i, cellW, height)}
              width={cellW}
              height={height}
              gridH={gridH}
              slotCount={shown.length}
              compact={compact}
              // With activities, the lever stays as it was until every one is
              // done. Without any, logged is done.
              done={
                marks?.[lever.key]?.length
                  ? marks[lever.key].every(Boolean)
                  : todayLevers.includes(lever.key)
              }
              marks={marks?.[lever.key]}
              index={i}
              holdable={holdable}
              draggable={draggable}
              editing={editing}
              isDragging={dragging === lever.id}
              onPress={() => onPress(lever)}
              onRename={onRename ? () => onRename(lever) : undefined}
              onPickUp={() => pickUp(lever.id)}
              onHover={(to) => hover(lever.id, to)}
              onDrop={(overTrash) => drop(lever, overTrash)}
              onEdit={holdable ? () => onEditingChange(true) : undefined}
              onMove={draggable ? (by) => move(lever.id, by) : undefined}
              onArchive={
                draggable && onArchive ? () => onArchive(lever) : undefined
              }
              onAddActivity={
                onAddActivity ? () => onAddActivity(lever) : undefined
              }
              badgeRef={i === 0 ? badgeRef : undefined}
            />
            );
          })}

        {doneInSlot && cellW > 0 && (
          <View
            style={{
              position: "absolute",
              width: cellW,
              left: slotAt(shown.length, cellW, height).x,
              top:
                slotAt(shown.length, cellW, height).y + (height - TAP) / 2,
            }}
          >
            <Button title="done" onPress={() => onEditingChange?.(false)} />
          </View>
        )}

        {/* Adding is offered where you notice it is missing — while looking at
            the buttons. Settings still has the full manager; this is only the
            one action people want from here. Deliberately quieter than a lever:
            it is not a thing you press to keep the day up. */}
        {canAdd && !editing && cellW > 0 && (
          <View
            style={{
              position: "absolute",
              width: cellW,
              height,
              left: slotAt(shown.length, cellW, height).x,
              top: slotAt(shown.length, cellW, height).y,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a lever"
              onPress={onAdd}
              android_ripple={ripple()}
              style={({ pressed }) => ({
                flex: 1,
                borderRadius: radius.md,
                borderWidth: 1,
                borderStyle: "dashed",
                borderColor: color.line,
                backgroundColor: pressFillFlat(color.surface, pressed),
                alignItems: "center",
                justifyContent: "center",
              })}
            >
              <Text
                style={{
                  ...androidMetrics,
                  fontFamily: "Inter_400Regular",
                  fontSize: size.xs,
                  color: color.inkMute,
                }}
              >
                + add a lever
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* With four levers there is no free slot, so "done" sits where the
          trash appears and steps aside for it. The space is held for as long
          as edit mode lasts: a row that came and went with every drag would
          move everything under it each time. */}
      <View
        style={doneBelow ? { minHeight: TRASH_TOP + TRASH_H } : undefined}
      >
        {onArchive && draggable && <Trash visible={dragging !== null} />}
        {doneBelow && dragging === null && (
          <View
            style={{ position: "absolute", left: 0, right: 0, top: TRASH_TOP }}
          >
            <Button title="done" onPress={() => onEditingChange?.(false)} />
          </View>
        )}
      </View>
    </View>
  );
}

const bar = { position: "absolute", backgroundColor: color.bg } as const;

/** How far below the grid the trash sits, and how tall it is. */
const TRASH_TOP = 16;
const TRASH_H = 64;

function LeverCell({
  lever,
  slot,
  width,
  height,
  gridH,
  slotCount,
  compact,
  done,
  marks,
  index,
  holdable,
  draggable,
  editing,
  isDragging,
  onPress,
  onRename,
  onPickUp,
  onHover,
  onDrop,
  onEdit,
  onMove,
  onArchive,
  onAddActivity,
  badgeRef,
}: {
  lever: LeverRow;
  slot: { x: number; y: number };
  width: number;
  height: number;
  gridH: number;
  slotCount: number;
  compact: boolean;
  done: boolean;
  marks?: boolean[];
  index: number;
  holdable: boolean;
  draggable: boolean;
  editing: boolean;
  isDragging: boolean;
  onPress: () => void;
  onRename?: () => void;
  onPickUp: () => void;
  onHover: (to: number) => void;
  onDrop: (overTrash: boolean) => void;
  onEdit?: () => void;
  onMove?: (by: number) => void;
  onArchive?: () => void;
  onAddActivity?: () => void;
  badgeRef?: RefObject<ViewInstance | null>;
}) {
  const reduce = useReduceMotion();
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const held = useSharedValue(0);
  const lastSlot = useSharedValue(-1);
  const [lifted, setLifted] = useState(false);

  // Where this cell rests. Animated so a neighbour displaced by a drag slides
  // into the gap instead of teleporting.
  const baseX = useSharedValue(slot.x);
  const baseY = useSharedValue(slot.y);

  // **The cell being dragged does not follow the reordering.** Its slot index
  // changes as it passes its neighbours, and springing to that new slot while
  // ALSO carrying the finger's translation double-counts the movement — the
  // button leaps out from under the finger on every swap. It stays frozen at
  // the slot it was picked up from; only the others move.
  useEffect(() => {
    if (isDragging) return;
    baseX.value = withSpring(slot.x, SPRING);
    baseY.value = withSpring(slot.y, SPRING);
  }, [isDragging, slot.x, slot.y, baseX, baseY]);

  // Callbacks change identity on every parent render, which happens on every
  // slot swap. The gesture calls these three stable functions instead, which
  // read the latest callbacks from a ref.
  //
  // **The ref is read on the JS side, inside these three functions, and never
  // from a worklet.** A worklet gets a COPY of what it closes over, so
  // `handlers.current` in there would be whatever it was when the worklet was
  // made, and a second drag would start from the order before the first.
  const handlers = useRef({ onPickUp, onHover, onDrop });
  useLayoutEffect(() => {
    handlers.current = { onPickUp, onHover, onDrop };
  }, [onPickUp, onHover, onDrop]);
  const pickUpJS = useCallback(() => handlers.current.onPickUp(), []);
  const hoverJS = useCallback((to: number) => handlers.current.onHover(to), []);
  // When the last hold ended. The finger that entered edit mode is still down
  // and lifts a moment after; that lift must not count as a tap on the lever
  // and open the rename the instant the wobble starts.
  const droppedAt = useRef(0);
  const dropJS = useCallback((overTrash: boolean) => {
    droppedAt.current = Date.now();
    handlers.current.onDrop(overTrash);
  }, []);

  // The wobble. Not while this one is in hand, which should sit still under
  // the finger, and never under reduce-motion, where an outline says it.
  const tilt = useSharedValue(0);
  const wobbling = editing && !isDragging && !reduce;
  useEffect(() => {
    if (!wobbling) {
      cancelAnimation(tilt);
      tilt.value = withTiming(0, { duration: 90 });
      return;
    }
    const swing = {
      duration: WOBBLE_MS[index % WOBBLE_MS.length],
      easing: Easing.inOut(Easing.sin),
    };
    tilt.value = WOBBLE_FROM[index % WOBBLE_FROM.length];
    tilt.value = withRepeat(
      withSequence(withTiming(1, swing), withTiming(-1, swing)),
      -1,
    );
    return () => cancelAnimation(tilt);
    // `index` changes as levers are reordered, and restarting the swing then
    // is a visible hitch for nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wobbling, tilt]);

  const pan = usePanGesture({
    // A tap logs; only a deliberate hold picks the button up. 500ms is React
    // Native's own long-press delay and iOS's (Android's system default is
    // 400ms). Much shorter and a slow tap enters edit mode instead of logging.
    activateAfterLongPress: 500,
    enabled: holdable || draggable,
    onActivate: () => {
      "worklet";
      scheduleOnRN(setLifted, true);
      scheduleOnRN(pickUpFeedback);
      scheduleOnRN(pickUpJS);
      if (!draggable) return;
      held.set(withTiming(1, { duration: 120 }));
      lastSlot.set(-1);
    },
    onUpdate: (e) => {
      "worklet";
      if (!draggable) return;
      dx.set(e.translationX);
      dy.set(e.translationY);

      // Measured from the frozen pickup position, not the current slot.
      const cx = baseX.get() + e.translationX + width / 2;
      const cy = baseY.get() + e.translationY + height / 2;
      const col = cx < width + GAP / 2 ? 0 : 1;
      const row = Math.max(0, Math.floor(cy / (height + GAP)));
      const to = Math.min(slotCount - 1, Math.max(0, row * 2 + col));

      // Only cross back to JS when the slot actually changes: `onUpdate`
      // fires every frame.
      if (to !== lastSlot.get()) {
        lastSlot.set(to);
        scheduleOnRN(hoverJS, to);
      }
    },
    onDeactivate: (e) => {
      "worklet";
      // Interrupted by the system is not a decision to archive.
      const overTrash =
        !e.canceled && baseY.get() + dy.get() + height / 2 > gridH + TRASH_TOP;
      held.set(withTiming(0, { duration: 120 }));
      dx.set(withSpring(0, SPRING));
      dy.set(withSpring(0, SPRING));
      scheduleOnRN(setLifted, false);
      scheduleOnRN(dropJS, overTrash);
    },
  });

  const animated = useAnimatedStyle(() => ({
    left: baseX.value,
    top: baseY.value,
    transform: [
      { translateX: dx.value },
      { translateY: dy.value },
      { scale: 1 + held.value * 0.04 },
      { rotate: `${tilt.value * WOBBLE_DEG}deg` },
    ],
    // The dragged cell has to sit over its neighbours, and over the trash.
    zIndex: held.value > 0 ? 10 : 0,
  }));

  // What a hold and a drag do, for someone who cannot see where to drag.
  // Offered whether or not edit mode is on: the mode is a visual state, and
  // making it a precondition here would be a step that says nothing.
  const actions = [
    onEdit && !editing && { name: "edit", label: "edit levers", run: onEdit },
    onAddActivity && {
      name: "activity",
      label: "add activity",
      run: onAddActivity,
    },
    onMove &&
      index > 0 && {
        name: "earlier",
        label: "move earlier",
        run: () => onMove(-1),
      },
    onMove &&
      index < slotCount - 1 && {
        name: "later",
        label: "move later",
        run: () => onMove(1),
      },
    onArchive && { name: "archive", label: "archive", run: onArchive },
  ].filter((a) => !!a);

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        // A lever that arrives fades in rather than appearing mid-grid; one
        // that leaves collapses toward its own centre and takes its space with
        // it, so the levers behind it slide up rather than jumping. The exit is
        // the slower of the two on purpose — a thing being removed should read
        // as a decision, and it is also the only moment the grid changes shape.
        entering={FadeIn.duration(180)}
        exiting={collapse}
        style={[{ position: "absolute", width, height }, animated]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: done }}
          accessibilityLabel={
            editing
              ? lever.label
              : done
                ? `${lever.label}, logged today. Opens what you did, or remove it`
                : `Log ${lever.label}`
          }
          accessibilityHint={
            holdable && !editing ? "Touch and hold to edit levers" : undefined
          }
          accessibilityActions={actions.map(({ name, label }) => ({
            name,
            label,
          }))}
          onAccessibilityAction={(e) =>
            actions.find((a) => a.name === e.nativeEvent.actionName)?.run()
          }
          // **A logged lever is still tappable**, and that is the whole undo
          // story. It used to be disabled, with a separate undo control sitting
          // under the grid — which meant logging one of two levers made that
          // column taller than its neighbour and reflowed the whole grid on
          // every tap. Now the lever is the only thing you ever press, and what
          // you can do with it lives behind it: add what else you did, or take
          // the day back. Only a drag in progress disables it.
          disabled={lifted}
          onPress={() => {
            if (editing) {
              if (Date.now() - droppedAt.current > 600) onRename?.();
              return;
            }
            // One crisp impact. Confirmation that the tap landed, not a
            // celebration — the register forbids that.
            tapFeedback();
            onPress();
          }}
          // `foreground: true` matters most here: this cell is absolutely
          // positioned inside an `Animated.View` and carries its own fill, so
          // a background ripple would be painted underneath it and never seen.
          android_ripple={lifted || editing ? undefined : ripple()}
          style={({ pressed }) => ({
            flex: 1,
            borderRadius: radius.md,
            // Reduce-motion's stand-in for the wobble: the same state, drawn
            // instead of moved.
            borderWidth: editing && reduce ? 2 : 1,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 12,
            borderColor:
              editing && reduce
                ? color.inkDim
                : done
                  ? color.line
                  : color.lineHi,
            backgroundColor: done
              ? color.surface
              : pressFill(color.surfaceHi, color.line, pressed && !editing),
          })}
        >
          <Text
            numberOfLines={1}
            style={{
              ...androidMetrics,
              fontFamily: "Inter_500Medium",
              fontSize: compact ? size.xs : size.sm,
              letterSpacing: 0.6,
              textTransform: "uppercase",
              color: done ? color.inkMute : color.ink,
            }}
          >
            {done ? `${lever.label} ✓` : lever.label}
          </Text>

          {/* One short line per activity this lever has: white once that one
              was done today, grey until then. Drawn, not touchable: the lever
              opens the picker, and the picker is where one is chosen. */}
          {marks && marks.length > 0 && (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                bottom: compact ? 4 : 9,
                flexDirection: "row",
                gap: 4,
              }}
            >
              {/* Two activities share a tick, a half each: half lit for one
                  done, all of it for both. An odd one out gets a whole tick
                  to itself. Ten activities is five ticks. */}
              {Array.from({ length: Math.ceil(marks.length / 2) }, (_, n) => {
                const pair = marks.slice(n * 2, n * 2 + 2);
                return (
                  <View
                    key={n}
                    style={{
                      width: 14,
                      height: 2,
                      borderRadius: 1,
                      overflow: "hidden",
                      flexDirection: "row",
                    }}
                  >
                    {pair.map((on, h) => (
                      <View
                        key={h}
                        style={{
                          flex: 1,
                          backgroundColor: on ? color.ink : color.lineHi,
                        }}
                      />
                    ))}
                  </View>
                );
              })}
            </View>
          )}
        </Pressable>

        {/* The target is inside the lever rather than centred on the corner it
            is drawn at: Android delivers no touches outside a parent's bounds,
            and the body of the lever is inert in edit mode anyway. */}
        {editing && onAddActivity && !lifted && (
          <Animated.View
            entering={reduce ? undefined : FadeIn.duration(140)}
            style={{ position: "absolute", top: 0, right: 0 }}
          >
            <Pressable
              ref={badgeRef}
              accessibilityRole="button"
              accessibilityLabel={`Add an activity to ${lever.label}`}
              onPress={onAddActivity}
              style={({ pressed }) => ({
                width: TAP,
                height: TAP,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <View
                style={{
                  position: "absolute",
                  top: -6,
                  right: -6,
                  width: BADGE,
                  height: BADGE,
                  borderRadius: BADGE / 2,
                  backgroundColor: color.ink,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {/* Two bars, not a "+" glyph: a font's plus sits on its own
                    maths axis and is never quite centred in a circle. */}
                <View style={{ ...bar, width: 10, height: 2 }} />
                <View style={{ ...bar, width: 2, height: 10 }} />
              </View>
            </Pressable>
          </Animated.View>
        )}
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * The drop target, visible only while something is being dragged.
 *
 * Labelled "archive", not "delete", because that is what it does — the entries
 * keep pointing at the lever's key and every past day stays exactly as it was.
 * `entries_lever_fk` is `on delete no action` specifically so the database
 * refuses to orphan history, so a real delete is not on offer here or anywhere.
 *
 * `color.down` is borrowed here rather than decorating with it: this is the one
 * control in the app that removes something, and the palette reserves red for
 * exactly that weight of statement.
 */
function Trash({ visible }: { visible: boolean }) {
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = withTiming(visible ? 1 : 0, { duration: 140 });
  }, [visible, shown]);

  const animated = useAnimatedStyle(() => ({
    opacity: shown.value,
    height: shown.value * TRASH_H,
    marginTop: shown.value * TRASH_TOP,
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          borderRadius: radius.md,
          borderWidth: 1,
          borderStyle: "dashed",
          borderColor: color.down,
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        },
        animated,
      ]}
    >
      <Text
        style={{
          ...androidMetrics,
          fontFamily: "Inter_400Regular",
          fontSize: size.xs,
          color: color.down,
        }}
      >
        drag here to archive
      </Text>
    </Animated.View>
  );
}
