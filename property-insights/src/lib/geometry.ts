import * as turf from "@turf/turf";
import type { Feature, Polygon } from "geojson";
import type { LatLng } from "@/lib/types";

export function closeRing(points: LatLng[]) {
  if (points.length === 0) {
    return points;
  }

  const first = points[0];
  const last = points[points.length - 1];

  if (first.lat === last.lat && first.lng === last.lng) {
    return points;
  }

  return [...points, first];
}

export function toPolygonFeature(points: LatLng[]): Feature<Polygon> {
  const ring = closeRing(points).map((point) => [point.lng, point.lat]);
  return turf.polygon([ring]);
}

export function polygonAreaSqM(points: LatLng[]) {
  if (points.length < 3) {
    return 0;
  }

  return turf.area(toPolygonFeature(points));
}

export function centroid(points: LatLng[]): LatLng {
  const feature = turf.centroid(toPolygonFeature(points));
  return {
    lat: feature.geometry.coordinates[1],
    lng: feature.geometry.coordinates[0],
  };
}

export function scalePolygon(points: LatLng[], factor: number) {
  const scaled = turf.transformScale(toPolygonFeature(points), factor);
  const [ring] = scaled.geometry.coordinates;

  return ring.slice(0, -1).map(([lng, lat]) => ({ lat, lng }));
}

export function bounds(points: LatLng[]) {
  return points.reduce(
    (acc, point) => ({
      north: Math.max(acc.north, point.lat),
      south: Math.min(acc.south, point.lat),
      east: Math.max(acc.east, point.lng),
      west: Math.min(acc.west, point.lng),
    }),
    {
      north: Number.NEGATIVE_INFINITY,
      south: Number.POSITIVE_INFINITY,
      east: Number.NEGATIVE_INFINITY,
      west: Number.POSITIVE_INFINITY,
    },
  );
}

export function rectangleAround(center: LatLng, latDelta: number, lngDelta: number) {
  return [
    { lat: center.lat + latDelta, lng: center.lng - lngDelta },
    { lat: center.lat + latDelta, lng: center.lng + lngDelta },
    { lat: center.lat - latDelta, lng: center.lng + lngDelta },
    { lat: center.lat - latDelta, lng: center.lng - lngDelta },
  ];
}
