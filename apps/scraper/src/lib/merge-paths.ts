import {
  cumulativeArcLengths,
  distanceMeters,
  pointAtArc,
  projectToPolyline,
  type LngLat,
} from "@moventis/shared";

/** Spacing of the points a path is compared at. */
const STEP_M = 5;
/** Closer than this to a drawn street is the same street: two carriageways of one avenue. */
const SAME_STREET_M = 25;
/** A stretch that never gets this far away is the other half of a roundabout, not a detour. */
const MIN_DETOUR_M = 40;
/** Touching a drawn street for less than this is crossing it, not joining it. */
const MIN_JOIN_M = 80;
/** Close enough to a drawn street for a branch to end on it without a visible jump. */
const TOUCHING_M = 8;
/** How far a branch follows its own road looking for the junction. */
const MAX_JOIN_M = 30;
/** How far back a path starts being compared with itself. */
const SELF_LAG_M = 60;
/** Largest sideways error allowed when dropping points; more turns curves into corners. */
const SIMPLIFY_M = 0.5;

interface Nearest {
  distance: number;
  point: LngLat;
}

function nearestOn(point: LngLat, lines: LngLat[][]): Nearest {
  let best: Nearest = { distance: Infinity, point };
  for (const line of lines) {
    if (line.length < 2) continue;
    const on = projectToPolyline(point, line).point;
    const distance = distanceMeters(point, on);
    if (distance < best.distance) best = { distance, point: on };
  }
  return best;
}

const closeBy = (n: Nearest | undefined) =>
  n && n.distance <= MIN_DETOUR_M ? n : undefined;

/**
 * Where a branch leaving the drawn streets at `index` meets them: the first
 * point along its own road that touches one, or `index` when none does, as on
 * the far carriageway of an avenue.
 */
function junction(nearest: Nearest[], index: number, step: 1 | -1): number {
  for (let i = 0; i <= MAX_JOIN_M / STEP_M; i++) {
    const at = nearest[index + i * step];
    if (!at || at.distance > SAME_STREET_M) break;
    if (at.distance <= TOUCHING_M) return index + i * step;
  }
  return index;
}

/** Evenly spaced points along a path, both ends included. */
function resample(path: LngLat[]): LngLat[] {
  const cum = cumulativeArcLengths(path);
  const length = cum[cum.length - 1] ?? 0;
  const steps = Math.max(1, Math.ceil(length / STEP_M));
  return Array.from({ length: steps + 1 }, (_, i) =>
    pointAtArc(path, cum, (length * i) / steps),
  );
}

/** Douglas-Peucker. */
function simplify(path: LngLat[]): LngLat[] {
  const first = path[0];
  const last = path[path.length - 1];
  if (path.length < 3 || !first || !last) return path;
  let farthest = 0;
  let split = 0;
  path.forEach((point, i) => {
    const { distance } = nearestOn(point, [[first, last]]);
    if (distance > farthest) [farthest, split] = [distance, i];
  });
  if (farthest <= SIMPLIFY_M) return [first, last];
  return [
    ...simplify(path.slice(0, split + 1)).slice(0, -1),
    ...simplify(path.slice(split)),
  ];
}

/** `[start, end)` of every run of `value` in `flags`. */
function runsOf(flags: boolean[], value: boolean): [number, number][] {
  const runs: [number, number][] = [];
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] !== value) continue;
    const start = i;
    while (i < flags.length && flags[i] === value) i++;
    runs.push([start, i]);
  }
  return runs;
}

/**
 * Merges a line's variants into one drawing with every street in it once.
 *
 * The longest path is the trunk. Every other path adds only the stretches where
 * it leaves what is already drawn, each joined back on at both ends. A path is
 * compared with its own earlier part too, since a single variant can go up and
 * down the same street.
 */
export function mergePaths(paths: LngLat[][]): LngLat[][] {
  const drawn: LngLat[][] = [];
  const lengthOf = (path: LngLat[]) => cumulativeArcLengths(path).at(-1) ?? 0;
  const longestFirst = paths
    .filter((path) => lengthOf(path) > 0)
    .sort((a, b) => lengthOf(b) - lengthOf(a));

  for (const path of longestFirst) {
    const points = resample(path);
    const lag = Math.ceil(SELF_LAG_M / STEP_M);
    const nearest = points.map((point, i) =>
      nearestOn(point, [...drawn, points.slice(0, Math.max(0, i - lag))]),
    );

    const isNew = nearest.map((n) => n.distance > SAME_STREET_M);
    for (const [start, end] of runsOf(isNew, false)) {
      const crossing = start > 0 && end < points.length;
      if (crossing && (end - start) * STEP_M < MIN_JOIN_M)
        isNew.fill(true, start, end);
    }

    for (const [start, end] of runsOf(isNew, true)) {
      const detour = nearest.slice(start, end);
      if (!detour.some((n) => n.distance > MIN_DETOUR_M)) continue;
      const from = junction(nearest, start - 1, -1);
      const to = junction(nearest, end, 1);
      // A line that starts beside its own return leg joins it, or it leaves a gap.
      const before =
        nearest[from] ??
        closeBy(nearestOn(points[0]!, [...drawn, points.slice(lag)]));
      const after = nearest[to];
      drawn.push(
        simplify([
          ...(before ? [before.point] : []),
          ...points.slice(from + 1, to),
          ...(after ? [after.point] : []),
        ]),
      );
    }
  }
  return drawn;
}
