import { afterEach, describe, expect, it, vi } from "vitest";
import type { Schedules } from "@moventis/shared";
import type * as StopScheduleModule from "./stop-schedule";

vi.mock("./stop-schedule", async (importOriginal) => {
  const actual = await importOriginal<typeof StopScheduleModule>();
  return { ...actual, getStopSchedule: vi.fn() };
});

import { getStopSchedule } from "./stop-schedule";
import {
  BOARD_FRESH_MS,
  BOARD_STALE_MS,
  clearStopBoards,
  fetchStopBoard,
  recentStopBoard,
} from "./stop-boards";

const mocked = vi.mocked(getStopSchedule);
const schedules: Schedules = [
  {
    externalLineId: "129",
    lineCode: "1",
    lineName: "x",
    selected: true,
    incidencias: null,
    journeys: [],
  },
];
const db = {
  stop: {
    findUnique: () =>
      Promise.resolve({
        routes: [{ externalId: "129", operatingDays: [] }],
      }),
  },
} as never;
const read = (priority: "high" | "batch" | "low" = "batch") =>
  fetchStopBoard(db, "10211", priority);

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  clearStopBoards();
});

describe("fetchStopBoard", () => {
  it("shares one request between callers, in flight and while fresh", async () => {
    mocked.mockResolvedValue(schedules);
    const [a, b] = await Promise.all([read(), read()]);
    const c = await read();
    expect(a).toBe(b);
    expect(c).toBe(a);
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked).toHaveBeenCalledWith("10211", "129", { priority: "batch" });
  });

  it("asks again once the board is no longer fresh", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mocked.mockResolvedValue(schedules);
    await read();
    vi.setSystemTime(Date.now() + BOARD_FRESH_MS);
    await read();
    expect(mocked).toHaveBeenCalledTimes(2);
  });

  it("keeps no failure, and keeps the last good board for a fallback", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mocked.mockResolvedValueOnce(schedules);
    const good = await read();

    vi.setSystemTime(Date.now() + BOARD_FRESH_MS);
    mocked.mockResolvedValueOnce(null);
    expect(await read()).toBeNull();
    // Still the last answer, for a plan whose fresh request failed...
    expect(recentStopBoard("10211")).toBe(good);
    // ...and the failure was not kept: the next caller asks again.
    mocked.mockRejectedValueOnce(new Error("shape changed"));
    await expect(read()).rejects.toThrow("shape changed");
    expect(mocked).toHaveBeenCalledTimes(3);

    vi.setSystemTime(good!.fetchedAt + BOARD_STALE_MS);
    expect(recentStopBoard("10211")).toBeNull();
  });

  it("asks a second route after a quick failure, not after a timeout", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const twoRoutes = {
      stop: {
        findUnique: () =>
          Promise.resolve({
            routes: [
              { externalId: "129", operatingDays: [] },
              { externalId: "130", operatingDays: [] },
            ],
          }),
      },
    } as never;

    mocked.mockResolvedValue(null);
    expect(await fetchStopBoard(twoRoutes, "10211", "high")).toBeNull();
    expect(mocked).toHaveBeenCalledTimes(2);

    mocked.mockClear();
    mocked.mockImplementation(() => {
      vi.setSystemTime(Date.now() + 8_000);
      return Promise.resolve(null);
    });
    expect(await fetchStopBoard(twoRoutes, "10211", "high")).toBeNull();
    expect(mocked).toHaveBeenCalledTimes(1);
  });

  it("raises a pending request to the priority of whoever joins it", async () => {
    let answer!: (value: Schedules) => void;
    mocked.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    const pin = read("low");
    await vi.waitFor(() => expect(mocked).toHaveBeenCalled());
    const tap = read("high");
    const plan = read("batch");

    // The queue holds this same ticket, so raising it moves the request.
    expect(mocked.mock.calls[0]![2]).toEqual({ priority: "high" });
    answer(schedules);
    expect(await tap).toBe(await pin);
    expect(await plan).toBe(await pin);
    expect(mocked).toHaveBeenCalledTimes(1);
  });
});
