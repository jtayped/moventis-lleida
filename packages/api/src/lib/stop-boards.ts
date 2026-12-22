import type { Schedules } from "@moventis/shared";
import type { createTRPCContext } from "../trpc";
import { getStopSchedule } from "./stop-schedule";
import {
  moventisQueue,
  type QueuePriority,
  type QueueTicket,
} from "./throttle";
import { toWallClock, utcStartOfLocalDay } from "./zoned-time";

type Db = ReturnType<typeof createTRPCContext>["db"];

/**
 * What Moventis lists at one stop: every line serving it, each journey's next
 * arrivals as absolute instants. One request answers for every line at the
 * stop whatever running route it names, so a board is keyed by the stop alone
 * and any caller can read any line out of it. The bus locator does not: it
 * compares ETAs across stops against one instant, and boards differ in age.
 */
export interface StopBoard {
  fetchedAt: number;
  schedules: Schedules;
}

/**
 * A board this recent is served without asking again. Shorter than every
 * client's refetch interval (30 s for the drawer and directions, 60 s for map
 * pins), so each refresh of one client reads afresh, while everyone looking at
 * the same stop inside that window shares one request.
 */
export const BOARD_FRESH_MS = 20_000;

/**
 * A board this old can still stand in when a fresh one does not arrive in
 * time. Its arrivals are absolute instants, so age only means the predictions
 * have not been updated, not that they have shifted; a couple of minutes of
 * that is better than falling back to the printed timetable.
 */
export const BOARD_STALE_MS = 2 * 60_000;

/** ~250 stops in the network; the bound only guards against a runaway key. */
const MAX_BOARDS = 600;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Before this Lleida hour, yesterday's service day can still be running. */
const NIGHT_SERVICE_END_HOUR = 6;

/** Enough to get past a line the calendar is wrong about, on either day. */
const MAX_ATTEMPTS = 3;

/**
 * A failure this late is Moventis hanging, and another route would hang too.
 * The drawer shows the timetable only once this request has failed.
 */
const RETRY_WITHIN_MS = 3_000;

const latest = new Map<string, StopBoard>();
const inflight = new Map<
  string,
  { ticket: QueueTicket; board: Promise<StopBoard | null> }
>();

/**
 * The order to ask Moventis about a stop's routes. Any route that is running
 * answers for every line at the stop, but a dormant one gets the
 * `{"idLinea":"N"}` sentinel for the whole stop, so running routes go first.
 * After midnight that includes yesterday's service day, which night lines are
 * still on.
 */
function askingOrder<R extends { operatingDays: { date: Date }[] }>(
  routes: R[],
  now: Date,
): R[] {
  const today = utcStartOfLocalDay(now).getTime();
  const night = toWallClock(now).hour < NIGHT_SERVICE_END_HOUR;
  const rank = ({ operatingDays }: R) => {
    const runs = (day: number) =>
      operatingDays.some((d) => d.date.getTime() === day);
    if (!night) return runs(today) ? 0 : 1;
    if (runs(today - DAY_MS)) return runs(today) ? 0 : 1;
    return runs(today) ? 2 : 3;
  };
  return [...routes].sort((a, b) => rank(a) - rank(b));
}

/**
 * Asks Moventis for the stop. An empty answer or a failed request moves on to
 * the next route, but a slow failure or a second one gives up, so an outage
 * costs one timeout. Null when nothing was listed and a request failed, because the
 * failed one may have been the one with the buses.
 */
async function askMoventis(
  db: Db,
  stopExternalId: string,
  ticket: QueueTicket,
): Promise<Schedules | null> {
  const now = new Date();
  const today = utcStartOfLocalDay(now);
  const yesterday = new Date(today.getTime() - DAY_MS);
  const stop = await db.stop.findUnique({
    where: { externalId: stopExternalId },
    select: {
      routes: {
        // An included relation is outside the `deletedAt: null` extension.
        where: { deletedAt: null },
        select: {
          externalId: true,
          operatingDays: { where: { date: { in: [yesterday, today] } } },
        },
        orderBy: { externalId: "asc" },
      },
    },
  });

  let failures = 0;
  const routes = askingOrder(stop?.routes ?? [], now);
  for (const route of routes.slice(0, MAX_ATTEMPTS)) {
    const schedules = await getStopSchedule(
      stopExternalId,
      route.externalId,
      ticket,
    );
    if (schedules?.length) return schedules;
    if (schedules) continue;
    failures++;
    if (failures === 2 || Date.now() - now.getTime() > RETRY_WITHIN_MS) break;
  }
  return failures ? null : [];
}

/**
 * The stop's board, fresh or from the last {@link BOARD_FRESH_MS}; null when
 * Moventis did not answer, which is never kept. Rejects when the response shape
 * changed. A request already in flight for the stop is shared, not repeated,
 * and takes the higher of the two priorities.
 */
export function fetchStopBoard(
  db: Db,
  stopExternalId: string,
  priority: QueuePriority,
): Promise<StopBoard | null> {
  const held = latest.get(stopExternalId);
  if (held && Date.now() - held.fetchedAt < BOARD_FRESH_MS)
    return Promise.resolve(held);
  const pending = inflight.get(stopExternalId);
  if (pending) {
    moventisQueue.promote(pending.ticket, priority);
    return pending.board;
  }

  const ticket = { priority };
  const board = askMoventis(db, stopExternalId, ticket)
    .then((schedules) => {
      if (!schedules) return null;
      const board = { fetchedAt: Date.now(), schedules };
      latest.delete(stopExternalId);
      latest.set(stopExternalId, board);
      if (latest.size > MAX_BOARDS) latest.delete(latest.keys().next().value!);
      return board;
    })
    .finally(() => inflight.delete(stopExternalId));
  inflight.set(stopExternalId, { ticket, board });
  return board;
}

/** The last board held for the stop, if it is within {@link BOARD_STALE_MS}. */
export function recentStopBoard(stopExternalId: string): StopBoard | null {
  const held = latest.get(stopExternalId);
  return held && Date.now() - held.fetchedAt < BOARD_STALE_MS ? held : null;
}

/** Test hook: the module-level boards would otherwise leak between cases. */
export function clearStopBoards(): void {
  latest.clear();
  inflight.clear();
}
