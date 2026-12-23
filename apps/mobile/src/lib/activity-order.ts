import { useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { type ActivityOrderMode } from "@four/core";

import { createStore } from "./store";

/**
 * How each lever's activities are ordered on this device.
 *
 * Device-local, like `guide.ts`, and for the same reason it is not a column:
 * the playbook table has no position, and adding one is a migration that every
 * query would then depend on. The cost is that a custom order does not follow
 * someone to a second phone, or to the browser.
 *
 * In memory first, AsyncStorage behind it, so a drag is reflected on the next
 * frame rather than after a disk round trip.
 */
export type LeverOrder = { mode: ActivityOrderMode; custom: string[] };
type Orders = Record<string, LeverOrder>;
type Loaded = { userId: string; orders: Orders };

const keyFor = (userId: string) => `activity.order.v1.${userId}`;

export const NO_ORDER: LeverOrder = { mode: "custom", custom: [] };

/**
 * Read it with `useSyncExternalStore` and use the value that RETURNS. There was
 * an `orderOf(lever)` here that read the store itself; the React Compiler
 * cached the call on `lever` alone, so an open sheet never saw a change — a
 * new sort did nothing and a dragged row slid back to where it came from.
 */
export const orderStore = createStore<Loaded | null>(null);

export async function loadActivityOrder(userId: string): Promise<void> {
  if (orderStore.get()?.userId === userId) return;
  let orders: Orders = {};
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId));
    if (raw) orders = JSON.parse(raw) as Orders;
  } catch {
    // Unreadable is "no custom order yet". The default is the order they were
    // added in, which is never wrong, only not theirs.
  }
  if (orderStore.get()?.userId === userId) return;
  orderStore.set({ userId, orders });
}

/**
 * One lever's order, live, loading it if this device has not yet. Every screen
 * that lists activities reads it through here, which is what keeps them the same.
 */
export function useActivityOrder(
  userId: string | undefined,
  lever: string,
): LeverOrder {
  const loaded = useSyncExternalStore(orderStore.subscribe, orderStore.get);
  useEffect(() => {
    if (userId) loadActivityOrder(userId);
  }, [userId]);
  if (!loaded || loaded.userId !== userId) return NO_ORDER;
  return loaded.orders[lever] ?? NO_ORDER;
}

/**
 * Replace one lever's order. Persisted in the background.
 *
 * Takes the user id so it works whether or not the stored orders have finished
 * loading. It used to return quietly when they had not, which made a drag or a
 * tap on the order control do nothing at all — no error, no change.
 */
export function setActivityOrder(
  userId: string,
  lever: string,
  order: LeverOrder,
) {
  const loaded = orderStore.get();
  const base = loaded?.userId === userId ? loaded.orders : {};
  const next: Loaded = { userId, orders: { ...base, [lever]: order } };
  orderStore.set(next);
  AsyncStorage.setItem(keyFor(userId), JSON.stringify(next.orders)).catch(
    () => {
      // The order holds until the app is closed. Harmless.
    },
  );
}
