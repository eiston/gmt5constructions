"use client";

import { useEffect, useMemo } from "react";
import { APIProvider, Map, useMap } from "@vis.gl/react-google-maps";
import type { PropertyInsights } from "@/lib/types";

type Props = {
  result: PropertyInsights | null;
};

function PolygonLayer({
  points,
  fillColor,
  fillOpacity,
  strokeColor,
  strokeWeight,
}: {
  points: PropertyInsights["polygons"]["lot"];
  fillColor: string;
  fillOpacity: number;
  strokeColor: string;
  strokeWeight: number;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || points.length < 3) {
      return;
    }

    const polygon = new google.maps.Polygon({
      paths: points,
      fillColor,
      fillOpacity,
      strokeColor,
      strokeWeight,
      map,
    });

    return () => {
      polygon.setMap(null);
    };
  }, [fillColor, fillOpacity, map, points, strokeColor, strokeWeight]);

  return null;
}

function FitBounds({ result }: Props) {
  const map = useMap();

  useEffect(() => {
    if (!map || !result) {
      return;
    }

    const bounds = new google.maps.LatLngBounds();

    result.polygons.lot.forEach((point) => bounds.extend(point));
    result.polygons.building.forEach((point) => bounds.extend(point));

    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, 80);
    }
  }, [map, result]);

  return null;
}

export function GoogleSatelliteMap({ result }: Props) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;

  const center = useMemo(
    () =>
      result?.location ?? {
        lat: 37.4220541,
        lng: -122.0853242,
      },
    [result],
  );

  if (!apiKey) {
    return (
      <div className="flex h-[460px] items-center justify-center bg-stone-100 px-6 text-center text-sm text-stone-600">
        Add <code className="mx-1 rounded bg-stone-200 px-1">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code>
        to render the satellite map.
      </div>
    );
  }

  return (
    <div className="h-[460px]">
      <APIProvider apiKey={apiKey}>
        <Map
          defaultCenter={center}
          defaultZoom={20}
          gestureHandling="greedy"
          mapTypeId="satellite"
          disableDefaultUI
        >
          {result ? (
            <>
              <PolygonLayer
                points={result.polygons.lot}
                fillColor="#f59e0b"
                fillOpacity={0.14}
                strokeColor="#d97706"
                strokeWeight={3}
              />
              <PolygonLayer
                points={result.polygons.building}
                fillColor="#111827"
                fillOpacity={0.28}
                strokeColor="#f8fafc"
                strokeWeight={2}
              />
              <FitBounds result={result} />
            </>
          ) : null}
        </Map>
      </APIProvider>
    </div>
  );
}
