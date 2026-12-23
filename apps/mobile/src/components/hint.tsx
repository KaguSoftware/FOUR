import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import {
  AppState,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import { useFocusEffect } from "expo-router";
import {
  calendarDate,
  EDIT_HINT_HOLD,
  editHintOptions,
  HINT_COPY,
  homeHint,
  SKIPPED_COPY,
  type HintId,
} from "@four/core";

import { useTabBarInset } from "@/components/screen";
import { useQuietNotice } from "@/components/snackbar";
import { Spotlight } from "@/components/spotlight";
import { useAndroidBack } from "@/lib/back";
import { guideStore, hintShown, markSeen } from "@/lib/guide";

/**
 * Hints: one card, on the real app, the first time a feature matters.
 *
 * Which one is due is decided in `@four/core` (`homeHint`), where it is
 * tested. This file is when to ask, and how a card behaves:
 *
 * - The lit element stays live. These sit over the real app, and a hint that
 *   swallowed the first tap on a lever would be a step added to logging.
 * - A tap anywhere else puts it away for good, and so does doing the thing it
 *   describes. It is marked seen then, not when it appears.
 */

/** This user's record on this device, once it has loaded. */
export function useGuide(userId?: string) {
  const loaded = useSyncExternalStore(guideStore.subscribe, guideStore.get);
  return loaded && (!userId || loaded.userId === userId) ? loaded.record : null;
}

/** The dashboard's hint, if it owes one. */
export function useHomeHint({
  userId,
  ready,
  down,
}: {
  userId?: string;
  /** Nothing else is being shown, and the status has loaded. */
  ready: boolean;
  down: number;
}) {
  const guide = useGuide(userId);
  const [chosen, setChosen] = useState<HintId | null>(null);
  const [opens, setOpens] = useState(0);

  useEffect(() => {
    let away = false;
    const sub = AppState.addEventListener("change", (s) => {
      // `inactive` is iOS showing the app switcher or a system sheet over the
      // app. Only a trip to the background makes the next one a new open.
      if (s === "background") away = true;
      if (s !== "active" || !away) return;
      away = false;
      hintShown.set(false);
      setOpens((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  // A card chosen for one screen must not appear over the other: the status
  // can reload underneath it and put the recovery screen up, or take it down.
  const fits = (id: HintId) => (id === "recovery") === down >= 3;
  const hint = ready && chosen && fits(chosen) ? chosen : null;

  useFocusEffect(
    useCallback(() => {
      if (!ready || !guide || hint) return;
      const next = homeHint({ guide, date: calendarDate(new Date()), down });
      if (!next) return;
      // One card per open, except the two about being down, which are about
      // right now.
      const urgent = next === "outage" || next === "recovery";
      if (hintShown.get() && !urgent) return;
      hintShown.set(true);
      setChosen(next);
      // `opens` asks the question again when the app comes back.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, guide, hint, down, opens]),
  );

  const close = useCallback(() => {
    if (hint) markSeen(hint);
    setChosen(null);
  }, [hint]);

  return { hint, close };
}

/** History's and Proof's: the first visit, whenever that is. */
export function useScreenHint(id: "history" | "proof", relevant: boolean) {
  const guide = useGuide();
  const [on, setOn] = useState(false);
  const due = relevant && !!guide && !!guide.seen.first && !guide.seen[id];

  useFocusEffect(
    useCallback(() => {
      if (due) setOn(true);
    }, [due]),
  );

  const close = useCallback(() => {
    markSeen(id);
    setOn(false);
  }, [id]);

  return { on: on && due, close };
}

export function Hint({
  id,
  target,
  scrollRef,
  measureKey,
  onClose,
}: {
  id: Exclude<HintId, "edit">;
  target: RefObject<ViewInstance | null>;
  scrollRef?: RefObject<ScrollViewInstance | null>;
  measureKey?: unknown;
  onClose: () => void;
}) {
  const clearBottom = useTabBarInset();
  const skip = useSkip(onClose);
  useBackCloses(onClose);

  return (
    <Spotlight
      stepKey={id}
      target={target}
      scrollRef={scrollRef}
      measureKey={measureKey}
      text={HINT_COPY[id]}
      live
      onNext={onClose}
      nextLabel="ok"
      onSkip={skip}
      skipLabel="skip"
      clearBottom={clearBottom}
      say="tap ok to continue"
    />
  );
}

/**
 * The edit-mode hint, which the user performs on their own levers.
 *
 * Holding is the whole lesson: once the levers shake, the card says what can
 * be done from there and asks for none of it. Leaving edit mode — by "done",
 * by a tap outside, or by having gone off to add an activity — ends it.
 */
export function EditHint({
  target,
  scrollRef,
  editing,
  levers,
  onClose,
}: {
  target: RefObject<ViewInstance | null>;
  scrollRef?: RefObject<ScrollViewInstance | null>;
  editing: boolean;
  levers: number;
  onClose: () => void;
}) {
  const clearBottom = useTabBarInset();
  const skip = useSkip(onClose);
  useBackCloses(onClose);

  // "Has edit mode been entered yet", kept from the props during render
  // rather than copied in an effect, which would render once with it wrong.
  const [held, setHeld] = useState(editing);
  if (editing && !held) setHeld(true);
  useEffect(() => {
    if (!editing && held) onClose();
  }, [editing, held, onClose]);

  return (
    <Spotlight
      stepKey={held ? "edit.options" : "edit.hold"}
      target={target}
      scrollRef={scrollRef}
      measureKey={editing}
      text={held ? editHintOptions(levers) : EDIT_HINT_HOLD}
      cue={held ? undefined : "hold"}
      live
      onNext={held ? onClose : undefined}
      nextLabel="ok"
      onScrim={onClose}
      onSkip={held ? undefined : skip}
      skipLabel="skip"
      place="above"
      clearBottom={clearBottom}
      say={
        held
          ? "tap ok to continue"
          : "touch and hold a lever, use its edit levers action, or skip"
      }
    />
  );
}

/** Out at once, then one quiet line saying where it went. */
function useSkip(onClose: () => void) {
  const quiet = useQuietNotice();
  return () => {
    onClose();
    quiet(SKIPPED_COPY);
  };
}

/** Back puts the card away rather than leaving the app. */
function useBackCloses(onClose: () => void) {
  useAndroidBack(
    useCallback(() => {
      onClose();
      return true;
    }, [onClose]),
  );
}
