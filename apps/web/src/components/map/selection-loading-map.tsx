"use client";

import { useRef, type CSSProperties } from "react";

import type { Stop } from "@moventis/db";
import { useBusFinder } from "@/context/buses";
import { FOCUS_ZOOM, hasPannedTo } from "@/components/map/initial-stop-focus";
import LoadingMap, { pinVars, zoomVars } from "@/components/map/loading-map";
import { PANEL_PAN_OFFSET_PX, useIsDesktop } from "@/hooks/use-is-desktop";
import { useLineLayers } from "@/hooks/use-line-layers";
import { toDrawing } from "@/lib/loading-view";
import { cn } from "@/lib/utils";
import { api } from "@/trpc/react";

const point = (lat: number, lng: number) =>
  toDrawing(lat, lng)
    .map((n) => n.toFixed(1))
    .join(" ");

/** Stops as lines of no length with round ends, which draw a circle. */
const dots = (stops: Stop[]) =>
  stops.map((s) => `M${point(s.latitude, s.longitude)}h0`).join("");

const Pins = ({
  stops,
  colorOf,
  style,
}: {
  stops: Stop[];
  colorOf: (stop: Stop) => string | undefined;
  style?: CSSProperties;
}) => {
  const colors = [...new Set(stops.map(colorOf))];
  return (
    <g style={style}>
      {/* A marker stands on its coordinate, so its centre is half a pin above. */}
      <g className="translate-y-[calc(max(var(--pin),var(--pin-rim))/-2/var(--scale))]">
        <path
          d={dots(stops)}
          vectorEffect="non-scaling-stroke"
          className="stroke-white stroke-(length:--pin-rim)"
        />
        {colors.map((color) => (
          <path
            key={color ?? "default"}
            d={dots(stops.filter((s) => colorOf(s) === color))}
            vectorEffect="non-scaling-stroke"
            className={cn("stroke-(length:--pin)", !color && "stroke-primary")}
            style={{ stroke: color }}
          />
        ))}
      </g>
    </g>
  );
};

interface SelectionLoadingMapProps {
  showLines: boolean;
  /** Whether Google's map exists underneath, on a view of its own. */
  mapCreated: boolean;
}

/** The loading map with the selected lines, their stops and the open stop on it. */
const SelectionLoadingMap = ({
  showLines,
  mapCreated,
}: SelectionLoadingMapProps) => {
  const {
    stops,
    preferidesStops,
    pinColorOf,
    selectedStopId,
    showPreferides,
    isPreferida,
  } = useBusFinder();
  const isDesktop = useIsDesktop();
  const layers = useLineLayers();

  // The stop `InitialStopFocus` opens the real map on: the one selected when that
  // map is created. Later selections do not move it, so they must not move this.
  const opening = useRef({ externalId: "", pans: false });
  if (!mapCreated) {
    const externalId = selectedStopId ?? "";
    opening.current = { externalId, pans: !hasPannedTo(externalId) };
  }
  const { externalId, pans } = opening.current;

  // Only reads what the stop drawer fetches. Fetching here would start first, and
  // the drawer restarts a request it did not make.
  const { data: stop } = api.stops.get.useQuery(
    { externalId },
    { enabled: false },
  );

  const drawn = [...stops, ...preferidesStops];
  if (stop && !drawn.some((s) => s.externalId === stop.externalId)) {
    drawn.push(stop);
  }
  const isSaved = (s: Stop) => showPreferides && isPreferida(s.externalId);

  return (
    <LoadingMap
      view={
        stop && pans
          ? {
              style: zoomVars(FOCUS_ZOOM),
              center: toDrawing(stop.latitude, stop.longitude),
              offsetX: isDesktop ? PANEL_PAN_OFFSET_PX : 0,
            }
          : undefined
      }
    >
      {showLines &&
        layers.map((layer, i) => (
          <path
            key={i}
            d={layer.paths
              .map(
                (path) =>
                  `M${path.map(([lng, lat]) => point(lat, lng)).join("L")}`,
              )
              .join("")}
            stroke={layer.color}
            strokeWidth={4}
            strokeOpacity={0.9}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      <Pins stops={drawn.filter((s) => !isSaved(s))} colorOf={pinColorOf} />
      {/* Saved stops keep their full pin at every zoom, as on the real map. */}
      <Pins
        stops={drawn.filter(isSaved)}
        colorOf={pinColorOf}
        style={pinVars("medium")}
      />
    </LoadingMap>
  );
};

export default SelectionLoadingMap;
