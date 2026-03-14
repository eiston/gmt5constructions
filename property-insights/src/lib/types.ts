export type LatLng = {
  lat: number;
  lng: number;
};

export type PropertyInsights = {
  address: string;
  formattedAddress: string;
  location: LatLng;
  boundarySource: "osm-building" | "estimated-building";
  boundarySourceLabel: string;
  summary: string;
  metrics: {
    lotSqM: number;
    lawnSqM: number;
    roofSqM: number;
    drivewaySqM: number;
    elevationM: number;
  };
  polygons: {
    lot: LatLng[];
    building: LatLng[];
  };
};
