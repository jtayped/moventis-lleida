import { httpBatchStreamLink, splitLink, type TRPCLink } from "@trpc/client";
import SuperJSON from "superjson";

import { type AppRouter } from "@moventis/api";
import { LOW_PRIORITY_HEADER } from "@moventis/shared";

/**
 * Batches low-priority queries (`trpc: { context: { lowPriority: true } }`)
 * apart from the rest and marks them for the server. A shared batch would carry
 * one priority for every query in it.
 */
export function priorityLink(url: string): TRPCLink<AppRouter> {
  const batch = (extra: Record<string, string>) =>
    httpBatchStreamLink<AppRouter>({
      transformer: SuperJSON,
      url,
      headers: () => ({ "x-trpc-source": "nextjs-react", ...extra }),
    });

  return splitLink({
    condition: (op) => op.context.lowPriority === true,
    true: batch({ [LOW_PRIORITY_HEADER]: "1" }),
    false: batch({}),
  });
}
