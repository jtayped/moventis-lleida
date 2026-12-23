"use client";
import { useEffect, useRef } from "react";
import { useMap } from "@vis.gl/react-google-maps";
import { api } from "@/trpc/react";
import { useBusFinder } from "@/context/buses";
import MapPinsRenderer from "@/components/map/pins/pins-renderer";
import { PANEL_PAN_OFFSET_PX, useIsDesktop } from "@/hooks/use-is-desktop";

/** Close enough to read the street a stop is on. */
export const FOCUS_ZOOM = 16;

/**
 * Stops already panned to, by `externalId`. Module-level on purpose: this
 * component lives inside the `<Map>`, which remounts whenever the colour scheme
 * changes, and a `useRef` flag would reset with it — flipping the theme would
 * yank the map back to the `?stop=` stop after the user had panned away.
 */
const pannedStopIds = new Set<string>();

/** Whether the map has already opened on this stop, and so will not again. */
export const hasPannedTo = (externalId: string) =>
  pannedStopIds.has(externalId);

/**
 * Makes a `?stop=` link land somewhere. On its own that param opens the drawer
 * over the default city-wide bounds with no pins, so closing the drawer leaves no
 * indication of where the stop is — the one case the drawer alone can't cover.
 *
 * So: centre the map on it, and render its pin when no selected line already
 * does. The pin stays after the drawer is closed, since that is exactly the
 * moment the map has to answer "where was that stop?".
 *
 * Only the stop from the URL is handled, and it pans once — panning on every
 * selection would yank the map out from under someone working along a line.
 */
const InitialStopFocus = () => {
  const map = useMap();
  const isDesktop = useIsDesktop();
  const { selectedStopId, stops, preferidesStops } = useBusFinder();

  // The selection at mount is the one that came from the URL.
  const externalId = useRef(selectedStopId).current;

  // Same query key as the drawer's and the pins', so this shares their result
  // instead of issuing a second request.
  const { data: stop } = api.stops.get.useQuery(
    { externalId: externalId ?? "" },
    { enabled: !!externalId },
  );

  useEffect(() => {
    if (!map || !stop || pannedStopIds.has(stop.externalId)) return;
    const focus = () => {
      pannedStopIds.add(stop.externalId);

      // Zoom before panning, and pan before offsetting: `panBy` is measured in
      // screen pixels, so it only means the right distance on the ground once the
      // zoom it will be read at is the current one.
      const zoom = map.getZoom();
      if (zoom === undefined || zoom < FOCUS_ZOOM) map.setZoom(FOCUS_ZOOM);
      map.panTo({ lat: stop.latitude, lng: stop.longitude });

      // Dead centre is behind the desktop column. Shoving the centre west puts the
      // stop in the middle of the map that is actually visible, which is the only
      // part of a `?stop=` link that has to land.
      if (isDesktop) map.panBy(-PANEL_PAN_OFFSET_PX, 0);
    };

    // A new map applies its opening bounds a moment after it is created, over any
    // zoom or pan made before that.
    if (map.getBounds()) return focus();
    const listener = google.maps.event.addListenerOnce(
      map,
      "bounds_changed",
      focus,
    );
    return () => listener.remove();
  }, [map, stop, isDesktop]);

  // Both layers, since either can already be drawing this stop: a `?stop=` link to
  // a saved stop would otherwise stack two markers on identical coordinates, which
  // React has no reason to warn about and the map renders as one slightly-wrong pin.
  const alreadyDrawn = [...stops, ...preferidesStops].some(
    (s) => s.externalId === stop?.externalId,
  );
  if (!stop || alreadyDrawn) return null;

  // Delegated rather than rendering a `MapPin` directly, to inherit the
  // zoom-bucket sizing every other pin on the map follows.
  return <MapPinsRenderer stops={[stop]} />;
};

export default InitialStopFocus;
