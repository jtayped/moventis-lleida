import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { currentSecond, subscribeToSeconds } from "./second-clock";

describe("subscribeToSeconds", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 10_700 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ticks once at the start of every second", () => {
    const seen: number[] = [];
    const stop = subscribeToSeconds(() => seen.push(currentSecond()));
    vi.advanceTimersByTime(3000);
    stop();
    expect(seen).toEqual([11, 12, 13]);
  });

  it("shares one timer, and drops it with the last listener", () => {
    const stops = [1, 2, 3].map(() => subscribeToSeconds(() => undefined));
    expect(vi.getTimerCount()).toBe(1);
    stops.forEach((stop) => stop());
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps ticking for the rest when a listener leaves during a tick", () => {
    let ticks = 0;
    const stopFirst = subscribeToSeconds(() => stopFirst());
    const stop = subscribeToSeconds(() => ticks++);
    vi.advanceTimersByTime(2000);
    stop();
    expect(ticks).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
