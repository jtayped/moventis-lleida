import z from "zod";
import { createTRPCRouter, publicProcedure } from "../trpc";
import type { Stop } from "@moventis/db";
import {
  LOW_PRIORITY_HEADER,
  readStoredTimetable,
  type Schedules,
} from "@moventis/shared";
import { normalizeText } from "../lib/stop-schedule";
import { fetchStopBoard } from "../lib/stop-boards";
import { TRPCError } from "@trpc/server";
import { journeyName, upcomingSchedules } from "../lib/timetable-views";
import { utcStartOfLocalDay } from "../lib/zoned-time";
import type { createTRPCContext } from "../trpc";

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
          journey: normalizeText(
            variant
              ? journeyName(
                  variant.description,
                  variant.trayectoIds,
                  row.trayectoId,
                )
              : route.name,
          ),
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
   * The map pins and the drawer both read this, as one client cache entry per
   * stop. A pin's request carries {@link LOW_PRIORITY_HEADER}: nobody asked for
   * that stop, so it must never be why a tapped one waits.
   *
   * `fetchedAt` identifies the stop board the times come from and `ageMs` is how
   * old it was when served, which a client can use whatever its clock says.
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
      const found = await findStop(ctx.db, input.externalId);
      const stop = {
        ...found,
        // Only what a line chip draws: this is fetched once per pin in view.
        routes: found.routes.map(({ code, name, color }) => ({
          code,
          name,
          color,
        })),
      };
      const answer = (schedules: Schedules, fetchedAt: number) => ({
        ...stop,
        schedules,
        fetchedAt,
        ageMs: Date.now() - fetchedAt,
        failedRoutes: [] as string[],
        timetableRoutes: [] as string[],
      });

      // Skip the live schedule fetch for a soft-deleted stop — it no longer exists
      // in the Moventis API and the request would fail or return stale data. A stop
      // whose every route has been withdrawn is the same case with a different
      // cause, so it takes the same exit rather than throwing: the stop still
      // renders (it may be saved), just with nothing to show.
      if (stop.deletedAt || stop.routes.length === 0) {
        return answer([], Date.now());
      }

      const board = await fetchStopBoard(
        ctx.db,
        stop.externalId,
        ctx.headers.has(LOW_PRIORITY_HEADER) ? "low" : "high",
      );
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
      return answer(
        board.schedules.filter((s) => validCodes.has(s.lineCode)),
        board.fetchedAt,
      );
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
});
