import z from "zod";
import { createTRPCRouter, publicProcedure } from "../trpc";
import type { Stop } from "@moventis/db";
import { readStoredTimetable, type Schedules } from "@moventis/shared";
import { normalizeText } from "../lib/stop-schedule";
import { fetchStopBoard } from "../lib/stop-boards";
import { TRPCError } from "@trpc/server";
import { upcomingSchedules } from "../lib/timetable-views";
import { utcStartOfLocalDay } from "../lib/zoned-time";
import type { createTRPCContext } from "../trpc";

/** The soonest bus of one line at one stop. */
export interface NextArrival {
  lineCode: string;
  arrivalTime: Date;
  isRealTime: boolean;
}

/** Every line at one stop with a bus still due, soonest first. */
export interface NextArrivals {
  externalId: string;
  lines: NextArrival[];
}

type Db = ReturnType<typeof createTRPCContext>["db"];

/**
 * A stop plus the `code` of every live line serving it — enough to draw its
 * line chips in a list, and no more.
 *
 * Codes only, deliberately: the colour of a line is already on the client, in
 * the weekly-cached `routes.getAll`. Sending it per stop per route would be the
 * same handful of hex strings repeated a few hundred times per response.
 */
export type StopWithLines = Stop & { lineCodes: string[] };

/**
 * The relation behind `StopWithLines`.
 *
 * `where: { deletedAt: null }` is not redundant with the client extension in
 * `packages/db/index.ts`: that extension injects the filter into `stop.findMany`
 * and `route.findMany` only, and never reaches an *included* relation. Without
 * it a withdrawn line keeps appearing as a chip on stops it no longer serves.
 * Same reason `get` filters the routes in its own `include`.
 */
const withLines = {
  routes: { where: { deletedAt: null }, select: { code: true } },
} as const;

/** Flattens the include above, so no caller has to know it was a relation. */
const toStopWithLines = ({
  routes,
  ...stop
}: Stop & { routes: { code: string }[] }): StopWithLines => ({
  ...stop,
  lineCodes: routes.map((r) => r.code),
});

/** One stop with the live lines serving it: what the drawer is about. */
async function findStop(db: Db, externalId: string) {
  const stop = await db.stop.findUnique({
    where: { externalId },
    // The `deletedAt: null` extension only covers `findMany`, so an included
    // relation comes back unfiltered: without this, a withdrawn route is still
    // listed on the stop.
    // Without the geometry, which the map loads per line and which would be most
    // of the answer.
    include: { routes: { where: { deletedAt: null }, omit: { path: true } } },
  });

  if (!stop) throw new TRPCError({ code: "NOT_FOUND" });
  return stop;
}

/** The stored timetable's next departures of these routes at one stop. */
async function loadTimetableSchedules(
  db: Db,
  stopExternalId: string,
  routeIds: string[],
): Promise<Schedules> {
  const now = new Date();
  const today = utcStartOfLocalDay(now);
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);

  const rows = await db.timetable.findMany({
    where: {
      routeId: { in: routeIds },
      date: { in: [yesterday, today] },
      stops: { has: stopExternalId },
    },
    select: {
      trayectoId: true,
      date: true,
      stops: true,
      trips: true,
      unpaired: true,
      route: {
        select: {
          externalId: true,
          code: true,
          name: true,
          variants: { select: { description: true, trayectoIds: true } },
        },
      },
    },
  });

  return upcomingSchedules(
    stopExternalId,
    rows.flatMap(({ route, ...row }) => {
      const timetable = readStoredTimetable(row);
      if (!timetable) return [];
      const variant = route.variants.find((v) =>
        v.trayectoIds.includes(row.trayectoId),
      );
      return [
        {
          line: route,
          journey: normalizeText(variant?.description ?? route.name),
          trayectoId: row.trayectoId,
          date: row.date.toISOString().slice(0, 10),
          timetable,
        },
      ];
    }),
    now,
  );
}

/** Timetable entries, and which of the routes got one. */
function withTimetable(routes: { code: string }[], timetable: Schedules) {
  const covered = new Set(timetable.map((s) => s.lineCode));
  const codes = routes.map((route) => route.code);
  return {
    schedules: timetable,
    timetableRoutes: codes.filter((code) => covered.has(code)),
    failedRoutes: codes.filter((code) => !covered.has(code)),
  };
}

export const stopsRouter = createTRPCRouter({
  getByRoute: publicProcedure
    .input(z.object({ routeCode: z.string() }))
    .query(async ({ ctx, input }): Promise<StopWithLines[]> => {
      const stops = await ctx.db.stop.findMany({
        where: { routes: { some: { code: input.routeCode } }, deletedAt: null },
        include: withLines,
      });

      return stops.map(toStopWithLines);
    }),
  getMany: publicProcedure
    .input(
      z.object({
        routeCodes: z.string().array(),
        query: z.string().optional(),
      }),
    )
    .query(async ({ ctx, input }): Promise<StopWithLines[]> => {
      const { routeCodes, query } = input;
      // If no routes are selected AND there is no search query, return nothing.
      if (routeCodes.length === 0 && !query) {
        return []; // Return an empty array immediately
      }

      const stops = await ctx.db.stop.findMany({
        where: {
          deletedAt: null,
          ...(routeCodes.length > 0 && {
            routes: {
              some: {
                code: {
                  in: routeCodes,
                },
              },
            },
          }),
          ...(query && {
            name: {
              contains: query,
              mode: "insensitive",
            },
          }),
        },
        include: withLines,
      });

      return stops.map(toStopWithLines);
    }),
  /**
   * Bare stops for the saved-stops list (`preferides`), which the client holds as
   * `externalId`s in localStorage and has to resolve to coordinates on every load.
   *
   * Deliberately database-only. `get` asks Moventis about the stop it is given,
   * so resolving N saved stops through it would push at least N calls through the
   * 5 req/s outbound throttle before the map can draw a single pin.
   *
   * Soft-deleted stops are included, unlike every other stop query here: a saved
   * stop that leaves the network still has to render, or its pin becomes
   * unremovable — the unsave control lives in the drawer that pin opens.
   */
  getByExternalIds: publicProcedure
    .input(z.object({ externalIds: z.string().array().max(200) }))
    .query(async ({ ctx, input }): Promise<Stop[]> => {
      if (input.externalIds.length === 0) return [];
      return ctx.db.stop.findMany({
        // `deletedAt: undefined` is not a no-op here: the client extension in
        // `packages/db/index.ts` spreads `{ deletedAt: null, ...where }` into every
        // `stop.findMany`, so an omitted key silently means "live rows only". The
        // explicit `undefined` overrides the injected null and restores "no filter".
        where: { deletedAt: undefined, externalId: { in: input.externalIds } },
      });
    }),
  /**
   * Keyed by `externalId` rather than the internal cuid: this id is what the
   * frontend puts in the `?stop=` URL param, so it has to stay stable across
   * database rebuilds (the scraper upserts stops by `externalId`).
   *
   * One Moventis answer lists every line at the stop, so a line it leaves out
   * has no arrivals rather than a failed fetch. If no route could be asked this
   * throws: an outage is not an empty timetable, and the client may still hold
   * live times that beat the printed ones. It asks `getFromTimetable` when it
   * does not.
   */
  get: publicProcedure
    .input(z.object({ externalId: z.string() }))
    .query(async ({ input, ctx }) => {
      const stop = await findStop(ctx.db, input.externalId);
      const none = {
        failedRoutes: [] as string[],
        timetableRoutes: [] as string[],
      };

      // Skip the live schedule fetch for a soft-deleted stop — it no longer exists
      // in the Moventis API and the request would fail or return stale data. A stop
      // whose every route has been withdrawn is the same case with a different
      // cause, so it takes the same exit rather than throwing: the stop still
      // renders (it may be saved), just with nothing to show.
      if (stop.deletedAt || stop.routes.length === 0) {
        return { ...stop, schedules: [], ...none };
      }

      const board = await fetchStopBoard(ctx.db, stop.externalId, "high");
      if (!board) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Moventis unreachable",
        });
      }

      // Keep only schedules for routes this stop belongs to — the Moventis API
      // returns schedules for all cities it operates in (e.g. Palma de Mallorca
      // lines 107, 123).
      const validCodes = new Set(stop.routes.map((r) => r.code));
      const schedules = board.schedules.filter((s) =>
        validCodes.has(s.lineCode),
      );

      return { ...stop, schedules, ...none };
    }),
  /**
   * `get` without Moventis: the same shape, every time read from the stored
   * timetable. For when the live board cannot be reached at all.
   */
  getFromTimetable: publicProcedure
    .input(z.object({ externalId: z.string() }))
    .query(async ({ input, ctx }) => {
      const stop = await findStop(ctx.db, input.externalId);
      const schedules = await loadTimetableSchedules(
        ctx.db,
        stop.externalId,
        stop.routes.map((route) => route.id),
      );
      // Nothing stored for the stop is not the same as no buses today.
      if (schedules.length === 0)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "No stored timetable for this stop",
        });
      return { ...stop, ...withTimetable(stop.routes, schedules) };
    }),
  /**
   * The soonest bus of each line at one stop — what the map pin shows once the
   * user has zoomed in far enough to read it.
   *
   * Read from the same stop board as `get` (`lib/stop-boards.ts`), in the low
   * lane: the pin layer spends one of these per visible stop, against the
   * 5 req/s gate. Deliberately not parameterised by the lines the caller cares
   * about, so every viewer shares a board whatever they have selected, and the
   * client picks which of these lines to show.
   */
  nextArrivals: publicProcedure
    .input(z.object({ externalId: z.string() }))
    .query(({ ctx, input }): Promise<NextArrivals> =>
      loadNextArrivals(ctx.db, input.externalId),
    ),
});

async function loadNextArrivals(
  db: Db,
  externalId: string,
): Promise<NextArrivals> {
  const stop = await findStop(db, externalId);

  // A soft-deleted stop no longer exists upstream, and one whose every route
  // has been withdrawn is the same case with a different cause. Neither is an
  // error: the pin still renders (it may be saved), it just has nothing to say.
  if (stop.deletedAt || stop.routes.length === 0)
    return { externalId, lines: [] };

  // `"low"`: nobody asked for this stop, the map is guessing they might glance
  // at it. It must never be the reason a drawer someone actually tapped waits —
  // which, before the lane existed, it measurably was.
  const board = await fetchStopBoard(db, externalId, "low");
  // Unreachable, not empty. A pin saying "no bus is coming" because Moventis
  // timed out is worse than a pin saying nothing — the client renders neither.
  if (!board)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Moventis unreachable",
    });

  // The upstream response carries lines from every city Moventis operates in
  // (Palma de Mallorca 107, 123 turn up in Lleida stops), so the stop's own
  // routes are the allowlist — the same guard `get` applies to its merge.
  const validCodes = new Set(stop.routes.map((r) => r.code));

  const soonest = new Map<string, NextArrival>();
  const now = Date.now();
  for (const schedule of board.schedules) {
    if (!validCodes.has(schedule.lineCode)) continue;
    for (const journey of schedule.journeys) {
      for (const time of journey.scheduledTimes) {
        if (time.arrivalTime.getTime() <= now) continue;
        const best = soonest.get(schedule.lineCode);
        if (best && best.arrivalTime.getTime() <= time.arrivalTime.getTime())
          continue;
        soonest.set(schedule.lineCode, {
          lineCode: schedule.lineCode,
          arrivalTime: time.arrivalTime,
          isRealTime: time.isRealTime,
        });
      }
    }
  }

  const lines = [...soonest.values()].sort(
    (a, b) => a.arrivalTime.getTime() - b.arrivalTime.getTime(),
  );

  return { externalId, lines };
}
