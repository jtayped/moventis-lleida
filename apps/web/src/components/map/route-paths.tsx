import { useEffect } from "react";
import { useMap, useMapsLibrary } from "@vis.gl/react-google-maps";
import { useLineLayers } from "@/hooks/use-line-layers";

/**
 * Draws the aggregated route geometry of every selected line on the map.
 *
 * All selected lines are fetched together so their geometry can be offset into
 * parallel "stripes": where multiple selected lines share a street, each colour
 * sits side-by-side instead of overlapping (see {@link useLineLayers}).
 * A solo line stays centred on the road.
 *
 * Each line's offset geometry is rendered as one GeoJSON MultiLineString on its
 * own `google.maps.Data` layer — one feature regardless of how many polyline
 * fragments the line has. GeoJSON uses [lng, lat] order, matching how the
 * coordinates are stored.
 */
const RoutePaths = () => {
  const map = useMap();
  const mapsLib = useMapsLibrary("maps");
  const layers = useLineLayers();

  useEffect(() => {
    if (!map || !mapsLib || !layers.length) return;

    const dataLayers = layers.map((layer) => {
      const d = new mapsLib.Data();
      d.addGeoJson({
        type: "Feature",
        geometry: { type: "MultiLineString", coordinates: layer.paths },
        properties: {},
      });
      d.setStyle({
        strokeColor: layer.color,
        strokeWeight: 4,
        strokeOpacity: 0.9,
        clickable: false,
      });
      d.setMap(map);
      return d;
    });

    return () => dataLayers.forEach((d) => d.setMap(null));
  }, [map, mapsLib, layers]);

  return null;
};

export default RoutePaths;
