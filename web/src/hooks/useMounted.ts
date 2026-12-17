"use client";

import { useSyncExternalStore } from "react";

/** Nothing to subscribe to: the value only ever changes from server to client. */
const noSubscribe = () => () => {};

/**
 * False on the server and through hydration, true afterwards.
 *
 * Chain reads and wallet state are gated on this so the markup React hydrates
 * matches the markup the server sent. Without it a read can land, or a wallet
 * can reconnect from storage, between the two renders, and a figure appears in
 * one tree but not the other.
 */
export function useMounted() {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}
