import { env } from "../config";

type GeocodeResult = {
  formattedAddress: string;
  city: string;
  lat: number;
  lng: number;
};

const hasMaps = (): boolean => Boolean(env.GOOGLE_MAPS_API_KEY);

const extractCity = (components: Array<{ long_name: string; types: string[] }>): string => {
  const city = components.find((c) => c.types.includes("locality"));
  if (city) {
    return city.long_name;
  }

  const alt = components.find((c) => c.types.includes("administrative_area_level_2"));
  return alt?.long_name ?? "";
};

export const geocodeAddress = async (address: string): Promise<GeocodeResult | null> => {
  if (!hasMaps()) {
    return null;
  }

  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", address);
  url.searchParams.set("key", env.GOOGLE_MAPS_API_KEY as string);

  const response = await fetch(url);
  if (!response.ok) {
    return null;
  }

  const data = (await response.json()) as {
    status: string;
    results?: Array<{
      formatted_address: string;
      geometry: { location: { lat: number; lng: number } };
      address_components: Array<{ long_name: string; types: string[] }>;
    }>;
  };

  if (data.status !== "OK" || !data.results || data.results.length === 0) {
    return null;
  }

  const first = data.results[0];
  return {
    formattedAddress: first.formatted_address,
    city: extractCity(first.address_components),
    lat: first.geometry.location.lat,
    lng: first.geometry.location.lng
  };
};

export const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const toRad = (n: number): number => (n * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const aa =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;

  const c = 2 * Math.atan2(Math.sqrt(aa), Math.sqrt(1 - aa));
  return R * c;
};
