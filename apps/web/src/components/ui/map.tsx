"use client";
import React, { useEffect, useRef, useState } from "react";
import { APIProvider, Map } from "@vis.gl/react-google-maps";
import { MAPS_API_KEY } from "@/lib/public-env";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLang } from "@/i18n/lang-context";
import { mapCopy } from "@/i18n/copy/map";

interface Coordinates {
  lat: number;
  lng: number;
}

interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

interface MapComponentProps {
  bounds?: MapBounds;
  defaultCenter?: Coordinates;
  defaultZoom?: number;
  mapId?: string;
  colorScheme?: "LIGHT" | "DARK";
  restrictions?: google.maps.MapRestriction | undefined | null;
  className?: string;
  /**
   * Covers the map until it has drawn its first tiles or someone uses it. Has to
   * show the same view: once the map exists, touches go through to it.
   */
  loading?: (created: boolean) => React.ReactNode;
  children?: React.ReactNode;
}

/** How long a loaded map may go without reporting its tiles before it is shown anyway. */
const TILES_TIMEOUT_MS = 10_000;

/** Matches the cover's `duration-500`. */
const FADE_MS = 500;

// Applied only when no Map ID is set. When a Map ID is configured, set styles
// via Google Cloud Console > Map Styles instead.
const MINIMAL_MAP_STYLES: google.maps.MapTypeStyle[] = [
  { featureType: "poi", stylers: [{ visibility: "off" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { elementType: "geometry", stylers: [{ color: "#f4f6f8" }] },
  {
    featureType: "landscape.natural",
    elementType: "geometry",
    stylers: [{ color: "#eef1f4" }],
  },
  {
    featureType: "road",
    elementType: "geometry",
    stylers: [{ color: "#ffffff" }],
  },
  {
    featureType: "road",
    elementType: "geometry.stroke",
    stylers: [{ color: "#e2e6ea" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry",
    stylers: [{ color: "#f0f2f5" }],
  },
  {
    featureType: "road.highway",
    elementType: "geometry.stroke",
    stylers: [{ color: "#d8dde3" }],
  },
  {
    featureType: "road.arterial",
    elementType: "labels.text.fill",
    stylers: [{ color: "#6b7280" }],
  },
  {
    featureType: "road.local",
    elementType: "labels.text.fill",
    stylers: [{ color: "#9ca3af" }],
  },
  {
    featureType: "water",
    elementType: "geometry",
    stylers: [{ color: "#d6e4f5" }],
  },
  {
    featureType: "water",
    elementType: "labels.text.fill",
    stylers: [{ color: "#7ea8c9" }],
  },
  {
    featureType: "administrative.locality",
    elementType: "labels.text.fill",
    stylers: [{ color: "#374151" }],
  },
  {
    featureType: "administrative.neighborhood",
    elementType: "labels.text.fill",
    stylers: [{ color: "#6b7280" }],
  },
];

const MapComponent = ({
  bounds,
  mapId,
  colorScheme,
  className,
  restrictions,
  defaultZoom = 1,
  defaultCenter = { lat: 0, lng: 0 },
  loading,
  children,
}: MapComponentProps) => {
  const t = mapCopy[useLang()].ui;

  // Where the map was last looking. Lives out here, in the component the
  // `key` below does *not* remount, so a theme flip recreates the map on the
  // same view instead of replaying `defaultBounds` and throwing away whatever
  // the user had panned and zoomed to.
  const cameraRef = useRef<{ center: Coordinates; zoom: number } | null>(null);
  const camera = cameraRef.current;

  // A blocked key, a dead connection or an ad blocker all end here. Without it
  // the page is a blank rectangle with the search field floating over nothing.
  const [loadFailed, setLoadFailed] = useState(false);

  // Up here for the same reason as the camera: a theme flip draws the new map
  // over the view the user is already on, so the cover must not come back.
  const [apiLoaded, setApiLoaded] = useState(false);
  const [created, setCreated] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [covered, setCovered] = useState(true);

  useEffect(() => {
    if (!apiLoaded || revealed) return;
    const timer = setTimeout(() => setRevealed(true), TILES_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [apiLoaded, revealed]);

  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setCovered(false), FADE_MS);
    return () => clearTimeout(timer);
  }, [revealed]);

  if (loadFailed) {
    return (
      <div className={className}>
        <div className="bg-muted/40 flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="text-muted-foreground max-w-xs text-sm">
            {t.mapLoadFailed}
          </p>
          <Button variant="outline" onClick={() => window.location.reload()}>
            {t.reload}
          </Button>
        </div>
      </div>
    );
  }

  const revealOnUse = created ? () => setRevealed(true) : undefined;

  return (
    <div
      className={cn("relative", className)}
      onPointerDownCapture={revealOnUse}
      onWheelCapture={revealOnUse}
      onKeyDownCapture={revealOnUse}
    >
      <APIProvider
        apiKey={MAPS_API_KEY}
        onLoad={() => setApiLoaded(true)}
        onError={() => setLoadFailed(true)}
      >
        <Map
          // `colorScheme` (like `mapId` and `renderingType`) is fixed at
          // creation time in the underlying Maps JS SDK — changing the prop in
          // place doesn't restyle a live map. Keying on it forces React to
          // unmount and recreate the map instead, which is the only way
          // switching between the light/dark styles Cloud Console associates
          // with this one Map ID actually applies.
          key={colorScheme}
          style={{ width: "100%", height: "100%" }}
          defaultBounds={camera ? undefined : bounds}
          restriction={restrictions}
          defaultCenter={
            camera ? camera.center : bounds ? undefined : defaultCenter
          }
          defaultZoom={camera ? camera.zoom : bounds ? undefined : defaultZoom}
          onCameraChanged={({ detail }) => {
            cameraRef.current = { center: detail.center, zoom: detail.zoom };
            setCreated(true);
          }}
          onTilesLoaded={() => setRevealed(true)}
          gestureHandling="greedy"
          disableDefaultUI
          mapId={mapId}
          colorScheme={mapId ? colorScheme : undefined}
          // Vector rendering is what production has always run and the Map
          // ID's light/dark styles verifiably apply under it. Before changing
          // this, test in a *visible* tab: WebGL and raster tiles both stall in
          // a hidden tab, which reads as "the style is not applied".
          renderingType={mapId ? "VECTOR" : undefined}
          styles={!mapId ? MINIMAL_MAP_STYLES : undefined}
        >
          {children}
        </Map>
      </APIProvider>
      {loading && covered && (
        <div
          className={cn(
            "absolute inset-0 z-1 transition-opacity duration-500",
            created && "pointer-events-none",
            revealed && "opacity-0",
          )}
        >
          {loading(created)}
        </div>
      )}
    </div>
  );
};

export default MapComponent;
