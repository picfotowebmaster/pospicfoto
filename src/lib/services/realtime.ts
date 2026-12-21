import { useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase/client";

export type RealtimePayload = {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: Record<string, unknown>;
  old: Record<string, unknown>;
};

export function useRealtime(
  channel: string,
  table: string,
  event: "INSERT" | "UPDATE" | "DELETE" | "*",
  callback: (payload: RealtimePayload) => void,
) {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(() => {
    const subscription = supabase
      .channel(channel)
      .on(
        "postgres_changes" as never,
        { event, schema: "public", table },
        ((payload: RealtimePayload) => callbackRef.current(payload)) as never,
      )
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  }, [channel, table, event]);
}
