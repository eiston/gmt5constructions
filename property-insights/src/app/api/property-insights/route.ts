import { NextResponse } from "next/server";
import * as turf from "@turf/turf";
import { z } from "zod";
import {
  centroid,
  polygonAreaSqM,
  rectangleAround,
  scalePolygon,
} from "@/lib/geometry";
import type { LatLng, PropertyInsights } from "@/lib/types";

const requestSchema = z.object({
  address: z.string().trim().min(5),
});

type GoogleGeocodeResponse = {
  results?: Array<{
    formatted_address: string;
    geometry: {
      location: LatLng;
    };
  }>;
  status?: string;
  error_message?: string;
};

type ElevationResponse = {
  results?: Array<{
    elevation: number;
  }>;
  status?: string;
};

type SolarInsightsResponse = {
  name?: string;
  center?: { latitude?: number; longitude?: number };
  wholeRoofStats?: {
    areaMeters2?: number;
  };
};

type OverpassResponse = {
  elements?: Array<{
    type: "way" | "relation";
    geometry?: Array<{ lat: number; lon: number }>;
    members?: Array<{
      geometry?: Array<{ lat: number; lon: number }>;
      role?: string;
      type?: string;
    }>;
  }>;
};

function env(key: string) {
  return process.env[key];
}

async function getJson<T>(url: string, init?: RequestInit) {
  const response = await fetch(url, {
    ...init,
    headers: init?.headers,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return (await response.json()) as T;
}

async function geocodeAddress(address: string, apiKey: string) {
  const params = new URLSearchParams({
    address,
    key: apiKey,
  });
  const payload = await getJson<GoogleGeocodeResponse>(
    `https://maps.googleapis.com/maps/api/geocode/json?${params.toString()}`,
  );

  if (payload.status !== "OK" || !payload.results?.length) {
    throw new Error(payload.error_message ?? "Address was not found.");
  }

  const [match] = payload.results;
  return {
    formattedAddress: match.formatted_address,
    location: match.geometry.location,
  };
}

async function getElevation(location: LatLng, apiKey: string) {
  const params = new URLSearchParams({
    locations: `${location.lat},${location.lng}`,
    key: apiKey,
  });
  const payload = await getJson<ElevationResponse>(
    `https://maps.googleapis.com/maps/api/elevation/json?${params.toString()}`,
  );

  return payload.results?.[0]?.elevation ?? 0;
}

async function getSolarRoofArea(location: LatLng, apiKey: string) {
  const params = new URLSearchParams({
    location: `${location.lat},${location.lng}`,
    key: apiKey,
  });

  try {
    const payload = await getJson<SolarInsightsResponse>(
      `https://solar.googleapis.com/v1/buildingInsights:findClosest?${params.toString()}`,
    );

    return payload.wholeRoofStats?.areaMeters2 ?? null;
  } catch {
    return null;
  }
}

function overpassQuery(location: LatLng) {
  return `[out:json][timeout:15];
    (
      way(around:80,${location.lat},${location.lng})["building"];
      relation(around:80,${location.lat},${location.lng})["building"];
    );
    out geom;`;
}

function normalizePolygon(raw: Array<{ lat: number; lon: number }>) {
  return raw.map((point) => ({
    lat: point.lat,
    lng: point.lon,
  }));
}

function relationOuterRing(
  members: NonNullable<OverpassResponse["elements"]>[number]["members"],
) {
  if (!members) {
    return null;
  }

  const outer = members.find(
    (member) => member.role === "outer" && member.geometry?.length,
  );

  return outer?.geometry ? normalizePolygon(outer.geometry) : null;
}

async function getNearestBuilding(location: LatLng) {
  try {
    const payload = await getJson<OverpassResponse>(
      "https://overpass-api.de/api/interpreter",
      {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=UTF-8",
        },
        body: overpassQuery(location),
      },
    );

    const candidates = (payload.elements ?? [])
      .map((element) => {
        const polygon =
          element.type === "way"
            ? element.geometry
              ? normalizePolygon(element.geometry)
              : null
            : relationOuterRing(element.members);

        if (!polygon || polygon.length < 3) {
          return null;
        }

        const center = centroid(polygon);
        const distance = turf.distance(
          turf.point([location.lng, location.lat]),
          turf.point([center.lng, center.lat]),
          { units: "meters" },
        );

        return { distance, polygon };
      })
      .filter((candidate): candidate is { distance: number; polygon: LatLng[] } =>
        Boolean(candidate),
      )
      .sort((left, right) => left.distance - right.distance);

    return candidates[0]?.polygon ?? null;
  } catch {
    return null;
  }
}

function estimateLotPolygon(building: LatLng[], roofSqM: number) {
  const buildingArea = polygonAreaSqM(building);

  if (buildingArea <= 1) {
    return scalePolygon(building, 1.6);
  }

  const targetLotArea = Math.max(roofSqM * 2.8, buildingArea * 2.3, 320);
  const factor = Math.min(Math.max(Math.sqrt(targetLotArea / buildingArea), 1.2), 3.4);
  return scalePolygon(building, factor);
}

function roundMetric(value: number) {
  return Math.round(value);
}

function summarize(sourceLabel: string, roofFromSolar: boolean) {
  const roofSource = roofFromSolar ? "Google Solar API roof area" : "footprint-derived roof area";

  return `Parcel boundary is a ${sourceLabel.toLowerCase()} estimate. Roof size uses ${roofSource}, while lawn and driveway are heuristic splits of the lot footprint.`;
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid property address." }, { status: 400 });
  }

  const apiKey = env("GOOGLE_MAPS_API_KEY");

  if (!apiKey) {
    return NextResponse.json(
      { error: "Missing GOOGLE_MAPS_API_KEY in the project environment." },
      { status: 500 },
    );
  }

  try {
    const geocode = await geocodeAddress(parsed.data.address, apiKey);
    const [elevationM, roofSqMFromSolar, osmBuilding] = await Promise.all([
      getElevation(geocode.location, apiKey),
      getSolarRoofArea(geocode.location, apiKey),
      getNearestBuilding(geocode.location),
    ]);

    const building =
      osmBuilding && polygonAreaSqM(osmBuilding) > 10
        ? osmBuilding
        : rectangleAround(geocode.location, 0.00008, 0.00008);

    const roofSqM = roofSqMFromSolar ?? polygonAreaSqM(building);
    const lot = estimateLotPolygon(building, roofSqM);
    const lotSqM = Math.max(polygonAreaSqM(lot), roofSqM);
    const drivewaySqM = Math.min(Math.max(lotSqM * 0.12, 24), lotSqM * 0.32);
    const lawnSqM = Math.max(lotSqM - roofSqM - drivewaySqM, 0);

    const boundarySource: PropertyInsights["boundarySource"] = osmBuilding
      ? "osm-building"
      : "estimated-building";

    const boundarySourceLabel =
      boundarySource === "osm-building"
        ? "OSM footprint + scaled parcel"
        : "Fallback building rectangle";

    const data: PropertyInsights = {
      address: parsed.data.address,
      formattedAddress: geocode.formattedAddress,
      location: geocode.location,
      boundarySource,
      boundarySourceLabel,
      summary: summarize(boundarySourceLabel, Boolean(roofSqMFromSolar)),
      metrics: {
        lotSqM: roundMetric(lotSqM),
        lawnSqM: roundMetric(lawnSqM),
        roofSqM: roundMetric(roofSqM),
        drivewaySqM: roundMetric(drivewaySqM),
        elevationM: roundMetric(elevationM),
      },
      polygons: {
        lot,
        building,
      },
    };

    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to compute property insights.",
      },
      { status: 500 },
    );
  }
}
