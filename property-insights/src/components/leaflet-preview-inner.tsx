"use client";

import "leaflet/dist/leaflet.css";
import { MapContainer, Polygon, TileLayer } from "react-leaflet";
import type { LatLngExpression } from "leaflet";
import type { PropertyInsights } from "@/lib/types";

type Props = {
  result: PropertyInsights | null;
};

function toLeafletPath(points: PropertyInsights["polygons"]["lot"]): LatLngExpression[] {
  return points.map((point) => [point.lat, point.lng]);
}

export default function LeafletPreviewInner({ result }: Props) {
  const center: LatLngExpression = result
    ? [result.location.lat, result.location.lng]
    : [37.4220541, -122.0853242];

  return (
    <div className="h-[320px]">
      <MapContainer
        center={center}
        zoom={19}
        scrollWheelZoom
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {result ? (
          <>
            <Polygon
              pathOptions={{
                color: "#b45309",
                fillColor: "#f59e0b",
                fillOpacity: 0.22,
                weight: 2,
              }}
              positions={toLeafletPath(result.polygons.lot)}
            />
            <Polygon
              pathOptions={{
                color: "#111827",
                fillColor: "#1f2937",
                fillOpacity: 0.38,
                weight: 2,
              }}
              positions={toLeafletPath(result.polygons.building)}
            />
          </>
        ) : null}
      </MapContainer>
    </div>
  );
}
