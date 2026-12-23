import type { QueryClient, QueryKey } from "@tanstack/react-query";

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
