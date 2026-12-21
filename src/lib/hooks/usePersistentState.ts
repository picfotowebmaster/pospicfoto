"use client";

import { useEffect, useRef, useState } from "react";

const WRITE_DELAY_MS = 150;

export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const raw = window.localStorage.getItem(key);
      return raw !== null ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  const pendingRef = useRef<{ key: string; value: T } | null>(null);

  useEffect(() => {
    pendingRef.current = { key, value };
    const timeout = setTimeout(() => {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* almacenamiento no disponible */
      }
      pendingRef.current = null;
    }, WRITE_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [key, value]);

  useEffect(() => {
    return () => {
      const pending = pendingRef.current;
      if (!pending) return;
      try {
        window.localStorage.setItem(
          pending.key,
          JSON.stringify(pending.value),
        );
      } catch {
        /* almacenamiento no disponible */
      }
      pendingRef.current = null;
    };
  }, []);

  return [value, setValue] as const;
}
