import type { QueryClient, QueryKey } from "@tanstack/react-query";
import type { Schedules } from "@moventis/shared";

/**
 * A stop board younger than this is shown as it is. It is the drawer's own
 * refetch interval: an open drawer shows times up to this old.
 */
export const STOP_FRESH_MS = 30_000;

/**
 * A `staleTime` counted from the board's age rather than from when the browser
 * received it, so a board that was already old on arrival goes stale sooner.
 */
export const freshFor =
  (ms: number) =>
  (query: { state: { data?: unknown } }): number => {
    const data = query.state.data as { ageMs: number } | undefined;
    return data ? Math.max(0, ms - data.ageMs) : 0;
  };

/**
 * Whether a request someone else started is all that stands between this stop
 * and fresh times. Read it before subscribing to the query, so the reader's own
 * request is not mistaken for it.
 */
export function isAwaitingAnother(client: QueryClient, queryKey: QueryKey) {
  const state = client.getQueryState<{ ageMs: number }>(queryKey);
  if (state?.fetchStatus !== "fetching") return false;
  return (
    !state.data ||
    Date.now() - state.dataUpdatedAt + state.data.ageMs >= STOP_FRESH_MS
  );
}

/**
 * Sends the request again as the caller's own. React Query would otherwise wait
 * on the one in flight, and a low-priority request stays at the back of the
 * server's queue unless a high-priority one for the same stop reaches it.
 */
export async function takeOver(
  client: QueryClient,
  queryKey: QueryKey,
  refetch: () => unknown,
) {
  await client.cancelQueries({ queryKey, exact: true });
  await refetch();
}

/**
 * How long a stop with no live times waits before showing its timetable. A
 * board the server already holds answers sooner than this, and should not be
 * preceded by a flash of printed times.
 */
export const TIMETABLE_GRACE_MS = 250;

/** Live boards leave out a journey whose next bus is further away than this. */
const LIVE_REACH_MS = 3 * 60 * 60_000;

/**
 * The timetable as it is shown while the live board loads: only what that board
 * is likely to list too, so little appears just to vanish. A line with no
 * journeys is left out, since the board may still have a late bus for it. One
 * time fewer per journey than the timetable gives, because a placeholder for
 * the next live bus takes the first place.
 */
export function timetableWhileWaiting(
  schedules: Schedules,
  now: number,
): Schedules {
  return schedules.flatMap((line) => {
    const journeys = line.journeys.flatMap((journey) => {
      const due = journey.scheduledTimes.filter(
        (time) => time.arrivalTime.getTime() > now,
      );
      const next = due[0]?.arrivalTime.getTime();
      return next !== undefined && next - now <= LIVE_REACH_MS
        ? [{ ...journey, scheduledTimes: due.slice(0, 4) }]
        : [];
    });
    return journeys.length > 0 ? [{ ...line, journeys }] : [];
  });
}
