import { describe, expect, it, vi } from "vitest";

const row = {
  id: "r1",
  externalId: "101",
  code: "1",
  name: "line 1",
  color: "#ffcc00",
  path: { paths: [[{ lat: 41.6, lng: 0.62 }]] },
};

// `getAll` reads the imported client, not `ctx.db`. The fake returns only the
// selected columns, as Prisma does, and every column without a `select`.
vi.mock("@moventis/db", () => ({
  db: {
    route: {
      findMany: ({ select }: { select?: Record<string, boolean> }) =>
        Promise.resolve([
          Object.fromEntries(
            Object.entries(row).filter(([key]) => !select || select[key]),
          ),
        ]),
    },
  },
}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

import { createCaller } from "../root";

describe("routes.getAll", () => {
  it("returns what the line list draws and no geometry", async () => {
    const caller = createCaller({ db: {} as never, headers: new Headers() });

    await expect(caller.routes.getAll()).resolves.toStrictEqual([
      { id: "r1", code: "1", name: "line 1", color: "#ffcc00" },
    ]);
  });
});
