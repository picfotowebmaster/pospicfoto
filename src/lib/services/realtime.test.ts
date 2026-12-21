import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useRealtime, type RealtimePayload } from "./realtime";
import { supabase } from "@/lib/supabase/client";

describe("useRealtime", () => {
  const unsubscribe = vi.fn();
  let handler: ((payload: RealtimePayload) => void) | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    handler = null;
    const channel = {
      on: vi.fn().mockImplementation((_event, _filter, cb) => {
        handler = cb;
        return channel;
      }),
      subscribe: vi.fn().mockReturnValue({ unsubscribe }),
    };
    vi.mocked(supabase.channel).mockReturnValue(channel as never);
  });

  it("no se resuscribe cuando cambia la identidad del callback", () => {
    const primerCallback = vi.fn();
    const segundoCallback = vi.fn();

    const { rerender } = renderHook(
      ({ callback }) => useRealtime("canal", "pedidos", "*", callback),
      { initialProps: { callback: primerCallback } },
    );

    expect(supabase.channel).toHaveBeenCalledTimes(1);

    rerender({ callback: segundoCallback });

    expect(supabase.channel).toHaveBeenCalledTimes(1);
    expect(unsubscribe).not.toHaveBeenCalled();

    handler?.({ eventType: "UPDATE", new: {}, old: {} });
    expect(primerCallback).not.toHaveBeenCalled();
    expect(segundoCallback).toHaveBeenCalledTimes(1);
  });

  it("se desuscribe al desmontar", () => {
    const { unmount } = renderHook(() =>
      useRealtime("canal", "pedidos", "*", vi.fn()),
    );
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
