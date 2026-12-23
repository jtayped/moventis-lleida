"use client";

import { useMemo } from "react";

import { useBusFinder } from "@/context/buses";
import { computeOffsetLayers, type LineInput } from "@/lib/route-offsets";
import { api } from "@/trpc/react";

/**
 * The geometry of every selected line, offset so that lines sharing a street
 * run side by side (see {@link computeOffsetLayers}).
 */
export function useLineLayers() {
  const { selectedRoutes, routes } = useBusFinder();

  const results = api.useQueries((t) =>
    selectedRoutes.map((code) =>
      t.routes.getPath({ code }, { staleTime: Infinity }),
    ),
  );

  // Build offset stripe geometry. Recomputed only when the selection or the set
  // of loaded geometry changes (query data references are stable while cached).
  const signature = selectedRoutes
    .map((code, i) => `${code}:${results[i]?.data?.paths.length ?? 0}`)
    .join(",");

  return useMemo(() => {
    const lines: LineInput[] = [];
    selectedRoutes.forEach((code, i) => {
      const data = results[i]?.data;
      if (!data?.paths.length) return;
      const color = routes.find((r) => r.code === code)?.color ?? "#1571FD";
      lines.push({ code, color, paths: data.paths });
    });
    return computeOffsetLayers(lines);
  }, [signature, routes]);
}
