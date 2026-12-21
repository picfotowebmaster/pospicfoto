"use client";

import { useSyncExternalStore } from "react";

let mql: MediaQueryList | null = null;
const listeners = new Set<() => void>();

function getMql(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  if (!mql) mql = window.matchMedia("(pointer: coarse)");
  return mql;
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(callback: () => void) {
  const media = getMql();
  if (!media) return () => {};
  const esPrimero = listeners.size === 0;
  listeners.add(callback);
  if (esPrimero) media.addEventListener("change", emit);
  return () => {
    listeners.delete(callback);
    if (listeners.size === 0) media.removeEventListener("change", emit);
  };
}

function getSnapshot() {
  return getMql()?.matches ?? false;
}

function getServerSnapshot() {
  return false;
}

export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
