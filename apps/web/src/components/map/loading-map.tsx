"use client";

import type { CSSProperties, ReactNode } from "react";

import { INITIAL_BOUNDS } from "@moventis/shared";
import { Spinner } from "@/components/ui/spinner";
import { mapCopy } from "@/i18n/copy/map";
import { useLang } from "@/i18n/lang-context";
import { DRAWING_ZOOM, sizeForZoom } from "@/lib/loading-view";
import { getZoomBucket, type ZoomBucket } from "@/lib/zoom-buckets";
import basemap from "./loading-basemap.svg";

/** The width of a stop's pin and of the white circle behind it, which dots lack. */
export const pinVars = (bucket: ZoomBucket) =>
  (bucket === "small"
    ? { "--pin": "10px", "--pin-rim": "0px" }
    : { "--pin": "24px", "--pin-rim": "28px" }) as CSSProperties;

/** What the drawing needs to know about a zoom level: `--scale` is pixels per drawing unit. */
export const zoomVars = (zoom: number) =>
  ({
    "--scale": 2 ** (zoom - DRAWING_ZOOM),
    ...pinVars(getZoomBucket(zoom)),
  }) as CSSProperties;

const viewRule = (zoom: number) =>
  `.loading-map-view{${Object.entries(zoomVars(zoom))
    .map(([name, value]) => `${name}:${value}`)
    .join(";")}}`;

/**
 * Opens the drawing at the zoom Google will pick for this screen. Container
 * queries rather than a measurement, so the server's HTML is already right.
 */
const FIT_CSS = [
  viewRule(12),
  ...[13, 14, 15, 16].map((zoom) => {
    const { width, height } = sizeForZoom(INITIAL_BOUNDS, zoom);
    return `@container (min-width:${width}px) and (min-height:${height}px){${viewRule(zoom)}}`;
  }),
].join("");

const { src } = basemap as { src: string };

/** Bottom to top, in the colours of `map-styles/`. */
const LAYERS: [id: string, className: string][] = [
  // Towns are the land around their streets, 36 drawing units wide, plus the areas mapped as built up.
  [
    "streets",
    "stroke-[#d8e2ec] dark:stroke-[#12141a] stroke-[calc(36px*var(--scale))]",
  ],
  ["built", "fill-[#d8e2ec] dark:fill-[#12141a]"],
  ["river", "stroke-[#d6e4f5] dark:stroke-[#0a1526] stroke-[11px]"],
  ["canal", "stroke-[#d6e4f5] dark:stroke-[#0a1526] stroke-[3px]"],
  ["lanes", "stroke-[#f0f4f7] dark:stroke-[#262a35] stroke-1"],
  ["streets", "stroke-[#f0f4f7] dark:stroke-[#262a35] stroke-1"],
  ["roads", "stroke-[#b0c0cc] dark:stroke-[#3a4150] stroke-[3.5px]"],
  ["roads", "stroke-[#f0f4f7] dark:stroke-[#262a35] stroke-[2.5px]"],
  ["highways", "stroke-[#9db0be] dark:stroke-[#4a5568] stroke-[4.5px]"],
  ["highways", "stroke-[#e4ecf2] dark:stroke-[#323848] stroke-[3px]"],
];

interface LoadingMapProps {
  /** Replaces the opening view: {@link zoomVars} and the pixels to move it by. */
  view?: { style: CSSProperties; center: [number, number]; offsetX: number };
  /** Drawn over the basemap, in the units of `lib/loading-view.ts`. */
  children?: ReactNode;
}

/**
 * A drawing of the city that stands in for Google's map while it loads, on the
 * same view and in the same colours.
 */
const LoadingMap = ({ view, children }: LoadingMapProps) => {
  const t = mapCopy[useLang()];
  const [x, y] = view?.center ?? [0, 0];

  return (
    <div className="@container-size relative h-full w-full touch-none overflow-hidden bg-[#cdd8e3] select-none dark:bg-[#1b1e26]">
      <style>{FIT_CSS}</style>
      <svg
        aria-hidden
        className="pointer-events-none size-full opacity-80 [animation-duration:3s] motion-safe:animate-pulse"
      >
        <svg
          x="50%"
          y="50%"
          className="loading-map-view overflow-visible"
          style={view?.style}
        >
          <g
            className="fill-none [stroke-linecap:round] [stroke-linejoin:round]"
            style={{
              transform: `translateX(${view?.offsetX ?? 0}px) scale(var(--scale)) translate(${-x}px, ${-y}px)`,
            }}
          >
            {LAYERS.map(([id, className], i) => (
              <use key={i} href={`${src}#${id}`} className={className} />
            ))}
            {children}
          </g>
        </svg>
      </svg>
      {/* Beside the tools card from `md`, under the line strip and its hint below it. */}
      <div className="absolute inset-x-0 top-40 flex justify-center md:top-6 md:left-[28rem]">
        <p
          role="status"
          className="bg-card text-card-foreground flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium shadow-lg"
        >
          <Spinner role={undefined} aria-label={undefined} aria-hidden />
          {t.loadingMap}
        </p>
      </div>
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener noreferrer"
        className="text-foreground/70 absolute right-1 bottom-[var(--nav-height)] text-[10px] leading-4 normal-case"
      >
        © OpenStreetMap
      </a>
    </div>
  );
};

export default LoadingMap;
