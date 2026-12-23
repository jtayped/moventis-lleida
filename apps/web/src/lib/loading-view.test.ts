import { describe, expect, it } from "vitest";

import { INITIAL_BOUNDS } from "@moventis/shared";
import { sizeForZoom, toDrawing } from "./loading-view";

describe("toDrawing", () => {
  it("puts the centre of the initial bounds at the origin", () => {
    const [left, top] = toDrawing(INITIAL_BOUNDS.north, INITIAL_BOUNDS.west);
    const [right, bottom] = toDrawing(
      INITIAL_BOUNDS.south,
      INITIAL_BOUNDS.east,
    );
    expect((left + right) / 2).toBeCloseTo(0, 1);
    expect((top + bottom) / 2).toBeCloseTo(0, 1);
  });

  it("measures web mercator pixels at zoom 14, y growing south", () => {
    const [x, y] = toDrawing(41.61, 0.6325);
    expect(x).toBeCloseTo((0.01 / 360) * 256 * 2 ** 14, 3);
    // A degree of latitude is 1/cos(lat) wider than one of longitude.
    expect(y / x).toBeCloseTo(1 / Math.cos((41.615 * Math.PI) / 180), 3);
  });
});

// The sizes at which a live Google map given INITIAL_BOUNDS changes zoom.
describe("sizeForZoom", () => {
  it.each([
    [14, { width: 605, height: 548 }],
    [15, { width: 1129, height: 1016 }],
  ])("opens at zoom %i from the size google does", (zoom, size) => {
    expect(sizeForZoom(INITIAL_BOUNDS, zoom)).toEqual(size);
  });
});
