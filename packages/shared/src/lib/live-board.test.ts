import { describe, expect, it } from "vitest";
import type { Schedules } from "../types/schedule";
import { soonestByLine } from "./live-board";

const NOW = Date.parse("2026-03-02T10:00:00Z");

/** One line's journeys, each entry a number of seconds from now. */
function line(code: string, ...journeys: number[][]): Schedules[0] {
  return {
    externalLineId: code,
    lineCode: code,
    lineName: `line ${code}`,
    selected: false,
    incidencias: null,
    journeys: journeys.map((offsets, i) => ({
      name: `journey ${i}`,
      scheduledTimes: offsets.map((s) => ({
        arrivalTime: new Date(NOW + s * 1000),
        isRealTime: true,
        accessible: null,
      })),
    })),
  };
}

const seconds = (schedules: Schedules) =>
  soonestByLine(schedules, NOW).map((n) => [
    n.lineCode,
    (n.arrivalTime.getTime() - NOW) / 1000,
  ]);

describe("soonestByLine", () => {
  it("takes each line's soonest bus over its journeys, soonest line first", () => {
    expect(seconds([line("2", [600, 900], [180]), line("6", [420])])).toEqual([
      ["2", 180],
      ["6", 420],
    ]);
  });

  it("never offers a bus that has passed", () => {
    expect(seconds([line("2", [-120, 300]), line("6", [-1])])).toEqual([
      ["2", 300],
    ]);
  });
});
