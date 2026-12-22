# AGENTS.md

Unofficial real-time bus site for Lleida. It shows Moventis lines, stops, timetables and arrivals on a map. pnpm + Turborepo monorepo.

The code is the source of truth. This file holds only what an agent needs before reading code and cannot learn from it. A rule about one piece of code goes in a comment or a test there.

## Commands

Run from the root. All environment variables live in one root `.env`; copy `.env.example`.

```bash
pnpm dev           # all apps
pnpm build
pnpm lint
pnpm typecheck
pnpm test          # no network or database
pnpm test:live     # against the real Moventis API; needs DATABASE_URL
pnpm format:check  # fix with pnpm format:write
pnpm --filter @moventis/db db:push         # apply the schema without a migration
pnpm --filter @moventis/scraper sync:dev   # sync the database once
```

## Production

- Merging to `main` deploys production, and nothing else does. `docs/deployment.md` is the runbook.
- Production `NEXT_PUBLIC_*` values are GitHub repository variables, inlined at image build. Changing them in Coolify does nothing. A new one needs `turbo.json`, `apps/web/Dockerfile`, `.github/workflows/release.yml` and the repository variable.
- The scraper applies the Prisma schema when it starts. It exits instead of applying a change that would lose data.

## Moventis API

Undocumented endpoints behind the official site, `https://www.moventis.es`. No authentication and no published rate limit, so keep the request rate low. The Zod schemas and recorded fixtures are the reference for response fields; check a live response before relying on anything they do not cover.

- `/es/moventis/es/lines`: the line feed, one row per line per operating day, for every city. Lleida is `ID_ZONA` `"2"`.
- `/api/json/GetTrayectos/{line}/{YYYYMMDD}`: a line's variants and their stops on one date.
- `/api/json/GetKMLs/{line}/{segment}`: one segment's geometry, as KML.
- `/api/json/GetParadas/{line}/{segment}/{YYYYMMDD}/0`: one segment's full timetable for a date.
- `/api/json/GetTiemposParada/es/{stop}/{line}/0`: the next arrivals of every line at a stop, live and scheduled. Naming a line that does not run that day returns an `idLinea: "N"` stub for the whole stop.

`{line}` and `{stop}` are `Route.externalId` and `Stop.externalId`; `{segment}` is an element of `RouteVariant.trayectoIds`.
