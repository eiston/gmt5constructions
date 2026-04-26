# LiDAR Map Viewer

NestJS app that serves a Google Maps satellite viewer with public Ontario LiDAR coverage overlays backed by the Ontario GeoHub ArcGIS services.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create an environment file:

```bash
cp .env.example .env
```

3. Set `GOOGLE_MAPS_API_KEY` in `.env`.

4. Start the app:

```bash
npm run start:dev
```

Open `http://localhost:3000`.

## API

- `GET /api/lidar/summary`
- `GET /api/lidar/packages`
- `GET /api/lidar/tiles?bbox=-80,42,-79,43&package=Lake%20Erie&limit=200`

The viewer uses the package index and tile index that power the public Ontario GeoHub LiDAR map.
