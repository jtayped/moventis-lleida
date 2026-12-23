/**
 * Draws the basemap of the loading map from OpenStreetMap data (© OpenStreetMap
 * contributors, ODbL) into `src/components/map/loading-basemap.svg`.
 *
 * Run it from `apps/web` with `node scripts/build-loading-map.mjs` (Node 22.18
 * or later, which reads the TypeScript import). It asks a public Overpass
 * server once and fails when that server is busy; wait a minute and run it again.
 */
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { toDrawing } from "../src/lib/loading-view.ts";

// The city and the first villages around it. South, west, north, east.
const BBOX = "41.55,0.53,41.69,0.72";
const QUERY = `[out:json][timeout:120][bbox:${BBOX}];
(
  way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential)$"];
  way[landuse~"^(residential|industrial|commercial|retail)$"];
  way[waterway=river][name="el Segre"];
  way[waterway=canal][name="Canal de Seròs"];
);
out geom;`;

/** How far, in drawing units, a simplified line may stray from the real one. */
const TOLERANCE = 2;

/** The shortest shape worth its bytes in each layer, in drawing units. */
const MIN_SPAN = {
  built: 60,
  river: 100,
  canal: 100,
  streets: 45,
  lanes: 200,
  roads: 20,
  highways: 20,
};

/** Which layer of the drawing an OpenStreetMap element belongs to. */
function layerOf({ highway, landuse, waterway }) {
  if (/^(motorway|trunk|primary)$/.test(highway)) return "highways";
  if (/^(secondary|tertiary)$/.test(highway)) return "roads";
  if (highway === "unclassified") return "lanes";
  if (highway) return "streets";
  return waterway ?? (landuse && "built");
}

/** How sharply the way `to` turns off the end of the way `from`: -1 is straight on. */
function turn(from, to) {
  const [bx, by] = from.at(-1);
  const [ax, ay] = from.at(-2);
  const [cx, cy] = to[1];
  const dot = (ax - bx) * (cx - bx) + (ay - by) * (cy - by);
  return dot / (Math.hypot(ax - bx, ay - by) * Math.hypot(cx - bx, cy - by));
}

/**
 * Joins lines that share an end, carrying straight on where several meet, so
 * each street is one path.
 */
function join(lines) {
  const key = (p) => p.join();
  const byEnd = new Map();
  const add = (line) => {
    for (const end of [line[0], line.at(-1)]) {
      byEnd.set(key(end), [...(byEnd.get(key(end)) ?? []), line]);
    }
  };
  lines.forEach(add);
  const left = new Set(lines);
  const joined = [];
  for (const start of lines) {
    if (!left.delete(start)) continue;
    let line = start;
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const end = key(line.at(-1));
        if (key(line[0]) === end) break;
        const onward = (way) => (key(way[0]) === end ? way : way.toReversed());
        const [next] = (byEnd.get(end) ?? [])
          .filter((way) => left.has(way))
          .sort((a, b) => turn(line, onward(a)) - turn(line, onward(b)));
        if (!next) break;
        left.delete(next);
        line = [...line, ...onward(next).slice(1)];
      }
      line = line.toReversed();
    }
    joined.push(line);
  }
  return joined;
}

/** Douglas-Peucker. */
function simplify(line) {
  if (line.length < 3) return line;
  const [ax, ay] = line[0];
  const [bx, by] = line.at(-1);
  const length = Math.hypot(bx - ax, by - ay);
  let worst = 0;
  let at = 0;
  line.forEach(([x, y], i) => {
    const distance = length
      ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length
      : Math.hypot(x - ax, y - ay);
    if (distance > worst) [worst, at] = [distance, i];
  });
  if (worst <= TOLERANCE) return [line[0], line.at(-1)];
  return [
    ...simplify(line.slice(0, at + 1)),
    ...simplify(line.slice(at)).slice(1),
  ];
}

const span = (line) => {
  const xs = line.map((p) => p[0]);
  const ys = line.map((p) => p[1]);
  return Math.hypot(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  );
};

/** Relative path commands on whole units: the shortest text for the same line. */
function toPath(lines) {
  let d = "";
  let [px, py] = [0, 0];
  for (const line of lines) {
    const points = line.map((p) => p.map(Math.round));
    d += points.reduce((path, [x, y], i) => {
      const [dx, dy] = [x - px, y - py];
      if (i > 0 && !dx && !dy) return path;
      [px, py] = [x, y];
      return `${path}${i ? (i > 1 && dx >= 0 ? " " : i > 1 ? "" : "l") : "m"}${dx}${dy < 0 ? "" : " "}${dy}`;
    }, "");
  }
  return d;
}

const response = await fetch("https://overpass-api.de/api/interpreter", {
  method: "POST",
  headers: { "User-Agent": "loading-map-build/1.0" },
  body: new URLSearchParams({ data: QUERY }),
});
if (!response.ok) throw new Error(`overpass answered ${response.status}`);
const { elements } = await response.json();

const layers = Object.fromEntries(Object.keys(MIN_SPAN).map((id) => [id, []]));
for (const { tags, geometry } of elements) {
  layers[layerOf(tags)].push(
    geometry.map(({ lat, lon }) => toDrawing(lat, lon)),
  );
}

const paths = Object.entries(layers).map(([id, lines]) => {
  const kept = join(lines)
    .filter((line) => span(line) > MIN_SPAN[id])
    .map(simplify);
  // Roads keep their width on screen at every zoom; rivers and towns grow.
  const road = /roads|highways|streets|lanes/.test(id)
    ? ' vector-effect="non-scaling-stroke"'
    : "";
  return `<path id="${id}"${road} d="${toPath(kept)}"/>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">
<!-- © OpenStreetMap contributors, ODbL: https://www.openstreetmap.org/copyright -->
${paths.join("\n")}
</svg>
`;
writeFileSync(
  new URL("../src/components/map/loading-basemap.svg", import.meta.url),
  svg,
);
for (const path of paths)
  console.log(path.slice(0, 22), path.length, gzipSync(path).length);
console.log(`${svg.length} bytes, ${gzipSync(svg).length} gzipped`);
