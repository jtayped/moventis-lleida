/** The journey planner is mounted only when the build sets `NEXT_PUBLIC_DIRECTIONS_ENABLED=true`. */
export const DIRECTIONS_ENABLED =
  process.env.NEXT_PUBLIC_DIRECTIONS_ENABLED === "true";
