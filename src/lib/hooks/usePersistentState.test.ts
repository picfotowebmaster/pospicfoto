import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { usePersistentState } from "./usePersistentState";

describe("usePersistentState", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("carga el valor guardado después de montar", async () => {
    window.localStorage.setItem("pref", JSON.stringify("guardado"));

    const { result } = renderHook(() => usePersistentState("pref", "inicial"));

    await waitFor(() => {
      expect(result.current[0]).toBe("guardado");
    });
  });

  it("persiste el último valor con debounce", async () => {
    const { result } = renderHook(() => usePersistentState("contador", 0));

    act(() => {
      result.current[1](1);
      result.current[1](2);
      result.current[1](3);
    });

    expect(window.localStorage.getItem("contador")).toBeNull();

    await waitFor(() => {
      expect(window.localStorage.getItem("contador")).toBe("3");
    });
  });
});
