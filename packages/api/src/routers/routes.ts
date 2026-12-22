import z from "zod";
import { db } from "@moventis/db";
import { routePathSchema, type RoutePath } from "@moventis/shared";
import { createTRPCRouter, publicProcedure } from "../trpc";
import { utcStartOfLocalDay } from "../lib/zoned-time";
import { unstable_cache } from "next/cache";

/**
 * How long the scraped route data below is served from cache.
 *
 * The scraper rewrites it every night, from another container, and nothing
 * tells this cache it happened. The TTL is therefore the only thing that brings
 * a new line, a renamed stop or a changed variant to the site. An hour costs
 * one query per entry per hour and shows a nightly sync by morning.
 */
const ROUTE_DATA_TTL_S = 60 * 60;

// Selected fields only: the whole list is inlined into the map page's HTML, so
// geometry would weigh down every visit. It is served per line by `getPath`.
const getCachedRoutes = unstable_cache(
  async () =>
    db.route.findMany({
      where: { deletedAt: null },
      select: { id: true, code: true, name: true, color: true },
    }),
  // Versioned for the same reason as `route-variant-stops-v2` below.
  ["all-bus-routes-v2"],
  { revalidate: ROUTE_DATA_TTL_S },
);

// Route geometry is large, so it's fetched lazily (only when a line is
// selected) and cached per line code.
const getCachedPath = unstable_cache(
  async (code: string): Promise<RoutePath> => {
    const route = await db.route.findFirst({
      where: { code, deletedAt: null },
      select: { path: true },
    });
    const parsed = routePathSchema.safeParse(route?.path);
    return parsed.success ? parsed.data : { paths: [] };
  },
  ["bus-route-path"],
  { revalidate: ROUTE_DATA_TTL_S },
);

const getCachedVariantStops = unstable_cache(
  async (code: string) => {
    const route = await db.route.findFirst({
      where: { code, deletedAt: null },
      select: {
        variants: {
          orderBy: [{ isPrincipal: "desc" }, { direction: "asc" }],
          select: {
            direction: true,
            description: true,
            isPrincipal: true,
            stops: {
              orderBy: { sequence: "asc" },
              select: {
                sequence: true,
                stop: { select: { id: true, externalId: true, name: true } },
              },
            },
          },
        },
      },
    });

    if (!route) return [];

    return route.variants.map((v) => ({
      direction: v.direction as "I" | "V",
      description: v.description,
      isPrincipal: v.isPrincipal,
      stops: v.stops.map((s, idx) => ({
        id: s.stop.id,
        externalId: s.stop.externalId,
        name: s.stop.name,
        index: idx,
        total: v.stops.length,
      })),
    }));
  },
  // Key is versioned: `unstable_cache` does not invalidate on payload shape
  // changes, so cached entries would be served without newly added fields.
  ["route-variant-stops-v2"],
  { revalidate: ROUTE_DATA_TTL_S },
);

export const routesRouter = createTRPCRouter({
  getAll: publicProcedure.query(() => getCachedRoutes()),
  getPath: publicProcedure
    .input(z.object({ code: z.string() }))
    .query(({ input }) => getCachedPath(input.code)),
  getVariantStops: publicProcedure
    .input(z.object({ code: z.string() }))
    .query(({ input }) => getCachedVariantStops(input.code)),
  /** Returns the line codes of routes that have at least one operating day today. */
  getTodayActive: publicProcedure.query(async ({ ctx }) => {
    // "Today" means today in Lleida, not on the (UTC) host: between midnight and
    // 02:00 CEST the two are different calendar days, and this would answer with
    // yesterday's active lines.
    const today = utcStartOfLocalDay(new Date());
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

    const active = await ctx.db.route.findMany({
      where: {
        deletedAt: null,
        operatingDays: { some: { date: { gte: today, lt: tomorrow } } },
      },
      select: { code: true },
    });

    return active.map((r) => r.code);
  }),
});
