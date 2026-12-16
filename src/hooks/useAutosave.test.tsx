import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useAutosave } from "./useAutosave";

describe("useAutosave.flush", () => {
  it("waits for a save already in progress before opening the CV studio", async () => {
    let finish!: () => void;
    const save = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("current master"));

    const first = result.current.flush();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    let secondFinished = false;
    const second = result.current.flush().then(() => { secondFinished = true; });
    expect(secondFinished).toBe(false);

    await act(async () => {
      finish();
      await Promise.all([first, second]);
    });
    expect(secondFinished).toBe(true);
  });

  it("reports a failed save to the caller", async () => {
    const save = vi.fn().mockRejectedValue(new Error("Could not save master"));
    const { result } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("current master"));
    await act(async () => {
      await expect(result.current.flush()).rejects.toThrow("Could not save master");
    });
    expect(result.current.status).toBe("error");
  });

  it("waits for a newer draft queued during an ongoing save", async () => {
    const finishes: Array<() => void> = [];
    const save = vi.fn(() => new Promise<void>((resolve) => { finishes.push(resolve); }));
    const { result } = renderHook(() => useAutosave(save));
    act(() => result.current.schedule("first"));
    const flush = result.current.flush();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    act(() => result.current.schedule("second"));
    let finished = false;
    const joined = result.current.flush().then(() => { finished = true; });

    await act(async () => { finishes[0](); });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(finished).toBe(false);
    await act(async () => {
      finishes[1]();
      await Promise.all([flush, joined]);
    });
    expect(save.mock.calls.map(([value]) => value)).toEqual(["first", "second"]);
    expect(finished).toBe(true);
  });
});
