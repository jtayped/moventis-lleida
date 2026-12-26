import { cumulativeArcLengths, type LngLat } from "@moventis/shared";
import { describe, expect, it } from "vitest";
import { mergePaths } from "./merge-paths.js";

/** A point `x` metres east and `y` metres north of central Lleida. */
const at = (x: number, y: number): LngLat => [
  0.62 + x / (111_320 * Math.cos((41.61 * Math.PI) / 180)),
  41.61 + y / 110_540,
];
const metres = (paths: LngLat[][]) =>
  paths.reduce((sum, p) => sum + (cumulativeArcLengths(p).at(-1) ?? 0), 0);

const street = [at(0, 0), at(500, 0), at(1000, 0)];

describe("mergePaths", () => {
  it("draws a street once when the return trip uses its other carriageway", () => {
    const merged = mergePaths([street, [at(990, 15), at(10, 15)]]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toHaveLength(2);
  });

  it("adds only the detour, joined to the street at both ends", () => {
    const back = [
      at(990, 0),
      at(700, 0),
      at(700, 200),
      at(300, 200),
      at(300, 0),
      at(10, 0),
    ];
    const merged = mergePaths([back, street]);
    expect(merged).toHaveLength(2);
    expect(metres(merged)).toBeGreaterThan(1750);
    expect(metres(merged)).toBeLessThan(1830);
    const middle = merged[1]!;
    expect(middle[0]![1]).toBeCloseTo(41.61, 3);
    expect(middle.at(-1)![1]).toBeCloseTo(41.61, 3);
  });

  it("follows a branch down to its junction instead of jumping across", () => {
    const merged = mergePaths([street, [at(500, 0), at(900, 400)]]);
    const start = merged[1]![0]!;
    expect(start[0]).toBeLessThan(at(512, 0)[0]);
  });

  it("keeps a path whole where it only crosses another", () => {
    const merged = mergePaths([street, [at(500, -400), at(500, 400)]]);
    expect(merged).toHaveLength(2);
    expect(metres(merged)).toBeCloseTo(1800, -1);
  });

  it("draws a street once when a single path runs up and down it", () => {
    const merged = mergePaths([[at(0, 0), at(1000, 0), at(0, 0)]]);
    expect(metres(merged)).toBeLessThan(1100);
  });

  it("returns nothing for paths without length", () => {
    expect(mergePaths([[], [at(0, 0)], [at(0, 0), at(0, 0)]])).toEqual([]);
  });
});
