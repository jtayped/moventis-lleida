/**
 * The build-time values the browser code reads. `env.js` validates them when
 * `next.config.js` loads it; importing it from client code would ship Zod to
 * every visitor. Next inlines only literal `process.env.NAME` reads.
 */
export const MAPS_API_KEY = process.env.NEXT_PUBLIC_MAPS_API_KEY ?? "";
export const MAPS_MAP_ID = process.env.NEXT_PUBLIC_MAPS_MAP_ID ?? "";
