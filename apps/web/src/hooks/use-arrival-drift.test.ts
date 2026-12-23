import { describe, expect, it } from "vitest";
import type { Schedules } from "@moventis/shared";
import { foldBoard } from "./use-arrival-drift";

const START = Date.now();

/** A fresh set of objects each call, as every response is. */
const board = (...minutes: number[]): Schedules => [
  {
    externalLineId: "130",
    lineCode: "2",
    lineName: "line 2",
    selected: false,
    incidencias: null,
    journeys: [
      {
        name: "centre",
        scheduledTimes: minutes.map((m) => ({
          arrivalTime: new Date(START + m * 60_000),
          isRealTime: true,
          accessible: null,
        })),
      },
    ],
  },
];

/** What each arrival card of this board would show. */
function read(stop: string, schedules: Schedules, fetchedAt: number) {
  const lookup = foldBoard(stop, schedules, fetchedAt);
  return schedules[0]!.journeys[0]!.scheduledTimes.map((time) => {
    const drift = lookup.get(time);
    return drift && [drift.deltaMs / 60_000, drift.seenCount];
  });
}

describe("drift over stop boards", () => {
  it("advances once per board, however often it is read", () => {
    read("a", board(10), START);

    expect(read("a", board(12), START + 30_000)).toEqual([[2, 2]]);
    expect(read("a", board(12), START + 30_000)).toEqual([[2, 2]]);
    expect(read("a", board(13), START + 60_000)).toEqual([[3, 3]]);
  });

  it("is not moved by a board older than the one it holds", () => {
    read("b", board(10), START);
    read("b", board(12), START + 30_000);

    expect(read("b", board(5), START)).toEqual([undefined]);
    expect(read("b", board(12), START + 30_000)).toEqual([[2, 2]]);
  });
});
