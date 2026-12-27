import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSleepTimer } from "./useSleepTimer";

describe("useSleepTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("expires once and clears its state", () => {
    const expire = vi.fn();
    const { result } = renderHook(() => useSleepTimer(expire));
    act(() => result.current.selectMinutes(15));
    expect(result.current.remainingSeconds).toBe(900);
    act(() => vi.advanceTimersByTime(15 * 60_000));
    expect(expire).toHaveBeenCalledTimes(1);
    expect(result.current.deadline).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("cancels and replaces a pending timer", () => {
    const expire = vi.fn();
    const { result } = renderHook(() => useSleepTimer(expire));
    act(() => result.current.selectMinutes(15));
    act(() => vi.advanceTimersByTime(60_000));
    act(() => result.current.selectMinutes(30));
    act(() => vi.advanceTimersByTime(14 * 60_000));
    expect(expire).not.toHaveBeenCalled();
    act(() => result.current.selectMinutes(0));
    act(() => vi.advanceTimersByTime(60 * 60_000));
    expect(expire).not.toHaveBeenCalled();
    expect(result.current.remainingSeconds).toBe(0);
  });

  it("ignores unsupported durations and cleans up on unmount", () => {
    const expire = vi.fn();
    const { result, unmount } = renderHook(() => useSleepTimer(expire));
    act(() => result.current.selectMinutes(15));
    const deadline = result.current.deadline;
    act(() => result.current.selectMinutes(-1));
    expect(result.current.deadline).toBe(deadline);
    unmount();
    act(() => vi.advanceTimersByTime(20 * 60_000));
    expect(expire).not.toHaveBeenCalled();
  });
});
