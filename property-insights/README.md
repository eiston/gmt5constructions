# Property Insights

First-pass Next.js prototype for entering a property address and returning:

- Google satellite imagery
- A property polygon overlay
- Estimated lot, lawn, roof, and driveway sizes
- Elevation data

## Stack

- Next.js 16
- Google Maps Geocoding API
- Google Maps Elevation API
- Google Maps Solar API `buildingInsights:findClosest` for roof area when coverage exists
- Google Maps JavaScript API for the satellite map
- Leaflet for a secondary geometry/debug view
- OpenStreetMap Overpass for a nearby building footprint fallback

## Setup

1. Install dependencies:

```bash
npm install
```

2. Copy the env template and fill in a Google Maps key with Geocoding, Elevation, JavaScript Maps, and Solar API access:

```bash
cp .env.example .env.local
```

3. Run the app:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Current behavior

- Address lookup is powered by Google Geocoding.
- Elevation comes from Google Elevation.
- Roof area prefers Google Solar API data.
- The main boundary polygon is a scaled lot estimate around the detected building footprint.
- The building footprint comes from OpenStreetMap Overpass when available, otherwise the app falls back to a small rectangle around the geocoded point.
- Lawn and driveway values are heuristic splits of the lot polygon, so they are useful for iteration but not yet survey-grade.

## Hugging Face CV candidates

These are good next-step options for replacing the heuristic lawn/driveway split with segmentation:

- [satellogic/segformer_b0_satellite_segmentation](https://huggingface.co/satellogic/segformer_b0_satellite_segmentation)
  Remote-sensing segmentation model that can be adapted for parcel-level land-cover masks.
- [isprs/segformer-b0-open-earth-map](https://huggingface.co/isprs/segformer-b0-open-earth-map)
  OpenEarthMap-style segmentation is closer to roof, pavement, vegetation, and bare-ground separation.
- [facebook/mask2former-swin-large-mapillary-vistas-semantic](https://huggingface.co/facebook/mask2former-swin-large-mapillary-vistas-semantic)
  Strong segmentation baseline, but street-scene oriented rather than true nadir satellite imagery.

For direct use, the cleanest path is a server-side inference step that crops a static satellite image around the parcel and sends it to a Hugging Face Inference endpoint. I did not wire that into this first iteration because the parcel crop strategy and class mapping still need validation.

## Limits

- Google Solar API does not cover every address.
- Parcel boundaries are estimated, not fetched from a county parcel source.
- OpenStreetMap building coverage varies by area.
- Google satellite tiles are displayed in the JS map; Leaflet is only used as a debug/analysis view in this iteration.
