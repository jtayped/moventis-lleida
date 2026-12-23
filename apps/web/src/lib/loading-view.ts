/**
 * The loading map's coordinates: Web Mercator pixels at zoom 14 from a fixed
 * point in the centre of Lleida, x east and y south. The basemap file is
 * generated in these units, so changing `ORIGIN` or `DRAWING_ZOOM` means
 * running `scripts/build-loading-map.mjs` again.
 */
const ORIGIN = { lat: 41.62, lng: 0.6225 };
export const DRAWING_ZOOM = 14;

/** Google's world is 256px wide at zoom 0 and doubles with every level. */
const WORLD = 256 * 2 ** DRAWING_ZOOM;

const mercator = (lat: number, lng: number): [number, number] => [
  (lng / 360) * WORLD,
  (-Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * WORLD,
];

export function toDrawing(lat: number, lng: number): [number, number] {
  const [x, y] = mercator(lat, lng);
  const [originX, originY] = mercator(ORIGIN.lat, ORIGIN.lng);
  return [x - originX, y - originY];
}

interface Bounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** The space Google's `fitBounds` leaves free on every side of the bounds. */
const FIT_PADDING = 40;

/**
 * The smallest map, in pixels, on which Google opens `bounds` at `zoom`. It
 * always picks a whole zoom level, the highest one that fits.
 */
export function sizeForZoom(bounds: Bounds, zoom: number) {
  const [left, top] = toDrawing(bounds.north, bounds.west);
  const [right, bottom] = toDrawing(bounds.south, bounds.east);
  const scale = 2 ** (zoom - DRAWING_ZOOM);
  return {
    width: Math.ceil((right - left) * scale + 2 * FIT_PADDING),
    height: Math.ceil((bottom - top) * scale + 2 * FIT_PADDING),
  };
}
