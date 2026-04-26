import { Injectable } from '@nestjs/common';
import { Copc } from 'copc';
import { Bounds } from 'copc/lib/utils';
import { cannyEdgeDetector, decode } from 'image-js';
import { inverse, Matrix } from 'ml-matrix';
import proj4 from 'proj4';
import sharp from 'sharp';

type ArcGisFeature<TAttributes> = {
  attributes: TAttributes;
  geometry?: {
    rings?: number[][][];
  };
};

type PackageAttributes = {
  OBJECTID: number;
  Package: string;
  Size_GB: number;
  DataAccess: string;
  PulseDensity: number;
  SensorType: string;
  CollectConditions: string;
  VertAccClass: number;
  Project: string;
};

type TileAttributes = {
  OBJECTID: number;
  TileName: string;
  FileName: string;
  Package: string;
  Download: string;
  FederalTileName: string;
  Project: string;
};

type BBox = {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
};

type TileQuery = {
  bbox?: BBox;
  downloadableOnly?: boolean;
  limit?: number;
  offset?: number;
  packageName?: string;
  project?: string;
};

type FeatureCollectionResponse<TAttributes> = {
  features: ArcGisFeature<TAttributes>[];
  exceededTransferLimit?: boolean;
};

type Point = {
  classification: number;
  x: number;
  y: number;
  z: number;
};

type RoofPlane = {
  aspectDegrees: number;
  inlierCount: number;
  pitchDegrees: number;
  rmseMeters: number;
};

type RoofPanel = RoofPlane & {
  areaSqm: number;
  ring: Array<{ lat: number; lng: number }>;
};

type RoofSample = Point & {
  mx: number;
  my: number;
};

type SplitLine = {
  angleDegrees: number;
  d: number;
  nx: number;
  ny: number;
  support: number;
};

type RoofDebugImages = {
  candidateLineCount: number;
  edgeImageDataUrl: string;
  orthophotoImageDataUrl: string;
  steps: Array<{
    imageDataUrl: string;
    label: string;
  }>;
};

type BufferedPointLoad = {
  bbox: { maxX: number; maxY: number; minX: number; minY: number };
  points: Point[];
};

type DetectionOptions = {
  boundaryMarginMeters?: number;
  cannyHigh?: number;
  cannyLow?: number;
  edgeMethod?: string;
  seamOffset?: number;
};

type BuildingFootprint = {
  id: number;
  ring: Array<{ lat: number; lng: number }>;
  tags: Record<string, string>;
};

const PACKAGE_INDEX_URL =
  'https://services1.arcgis.com/TJH5KDher0W13Kgo/arcgis/rest/services/Ontario_Classified_Point_Cloud_Lidar_Derived_WFL1/FeatureServer/0/query';
const TILE_INDEX_URL =
  'https://services1.arcgis.com/TJH5KDher0W13Kgo/arcgis/rest/services/OntarioClassifiedPC_LidarDerived_TileIndex/FeatureServer/0/query';
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const TORONTO_ORTHO_URL =
  'https://gis.toronto.ca/arcgis/rest/services/basemap/cot_ortho/MapServer/export';
const BUILDING_CLASSIFICATION = 6;
const CLASSIFICATIONS_TO_EXCLUDE = new Set([2, 7, 9, 18]);

@Injectable()
export class LidarService {
  async getSummary() {
    const result = await this.queryArcGis<PackageAttributes>(
      PACKAGE_INDEX_URL,
      {
        where: '1=1',
        outFields: ['OBJECTID', 'Package', 'Size_GB', 'Project'],
        resultRecordCount: 500,
        returnGeometry: false,
      },
    );
    const packages = result.features.map((feature) => ({
      id: feature.attributes.OBJECTID,
      package: feature.attributes.Package,
      sizeGb: feature.attributes.Size_GB,
      project: feature.attributes.Project,
    }));
    const projects = [...new Set(packages.map((item) => item.project))].sort();

    return {
      packageCount: packages.length,
      projects,
    };
  }

  async getPackages(project?: string) {
    const where = this.buildWhereClause({
      project,
    });
    const result = await this.queryArcGis<PackageAttributes>(
      PACKAGE_INDEX_URL,
      {
        where,
        outFields: [
          'OBJECTID',
          'Package',
          'Size_GB',
          'DataAccess',
          'PulseDensity',
          'SensorType',
          'CollectConditions',
          'VertAccClass',
          'Project',
        ],
        resultRecordCount: 500,
        returnGeometry: true,
      },
    );

    return result.features.map((feature) => ({
      id: feature.attributes.OBJECTID,
      package: feature.attributes.Package,
      sizeGb: feature.attributes.Size_GB,
      dataAccessHtml: feature.attributes.DataAccess,
      pulseDensity: feature.attributes.PulseDensity,
      sensorType: feature.attributes.SensorType,
      collectConditions: feature.attributes.CollectConditions,
      verticalAccuracyClass: feature.attributes.VertAccClass,
      project: feature.attributes.Project,
      rings: this.toLngLatRings(feature.geometry?.rings),
    }));
  }

  async getTiles(query: TileQuery) {
    const limit = Math.min(Math.max(query.limit ?? 250, 1), 2000);
    const where = this.buildWhereClause({
      downloadableOnly: query.downloadableOnly ?? true,
      packageName: query.packageName,
      project: query.project,
    });
    const result = await this.queryArcGis<TileAttributes>(TILE_INDEX_URL, {
      where,
      geometry: query.bbox,
      outFields: [
        'OBJECTID',
        'TileName',
        'FileName',
        'Package',
        'Download',
        'FederalTileName',
        'Project',
      ],
      resultOffset: query.offset ?? 0,
      resultRecordCount: limit,
      returnGeometry: true,
    });

    return {
      count: result.features.length,
      exceededTransferLimit: Boolean(result.exceededTransferLimit),
      tiles: result.features.map((feature) => ({
        id: feature.attributes.OBJECTID,
        tileName: feature.attributes.TileName,
        fileName: feature.attributes.FileName,
        package: feature.attributes.Package,
        downloadUrl: feature.attributes.Download,
        federalTileName: feature.attributes.FederalTileName,
        project: feature.attributes.Project,
        rings: this.toLngLatRings(feature.geometry?.rings),
      })),
    };
  }

  async getRoofPitch(
    lat: number,
    lng: number,
    options: DetectionOptions = {},
  ) {
    const building = await this.loadBuildingFootprint(lat, lng);
    const tiles = await this.getTiles({
      bbox: {
        minLng: lng - 0.0006,
        minLat: lat - 0.0006,
        maxLng: lng + 0.0006,
        maxLat: lat + 0.0006,
      },
      downloadableOnly: true,
      limit: 20,
    });
    const tile = [...tiles.tiles].sort(
      (left, right) =>
        this.tileRecencyScore(right) - this.tileRecencyScore(left),
    )[0];

    if (!tile) {
      throw new Error('No LiDAR point cloud tile intersects this address.');
    }

    const analysis = await this.analyzeRoofPitch(
      tile.downloadUrl,
      building.ring,
      options,
    );

    return {
      analysis,
      building,
      tile: {
        downloadUrl: tile.downloadUrl,
        fileName: tile.fileName,
        package: tile.package,
        project: tile.project,
        tileName: tile.tileName,
      },
    };
  }

  private async analyzeRoofPitch(
    downloadUrl: string,
    footprintRing: Array<{ lat: number; lng: number }>,
    detectionOptions: DetectionOptions,
  ) {
    const copc = await Copc.create(downloadUrl);
    const projection = this.extractHorizontalWkt(copc.wkt);
    const projectedFootprint = footprintRing.map(({ lng, lat }) =>
      proj4('EPSG:4326', projection, [lng, lat]),
    );
    const footprintBBox = this.projectedBbox(projectedFootprint);
    const hierarchyNodes = await this.loadHierarchyNodes(downloadUrl, copc);
    const leafKeys = this.findIntersectingLeafKeys(
      copc.info.cube as [number, number, number, number, number, number],
      hierarchyNodes,
      footprintBBox,
    );

    const bufferedPointLoad = await this.loadBufferedPoints(
      downloadUrl,
      copc,
      hierarchyNodes,
      leafKeys,
      footprintBBox,
    );
    const inferredOutline =
      this.inferRoofOutline(bufferedPointLoad.points, projectedFootprint) ??
      this.ensureClosedRing(projectedFootprint);
    const inferredOutlineRing = inferredOutline
      .slice(0, -1)
      .map(([x, y]) => {
        const [lng, lat] = proj4(projection, 'EPSG:4326', [x, y]);
        return { lat, lng };
      });
    const footprintPoints = bufferedPointLoad.points.filter((point) =>
      this.pointInPolygon(inferredOutline, [point.x, point.y]),
    );
    if (footprintPoints.length < 50) {
      throw new Error(
        'Not enough LiDAR returns were found inside the building footprint.',
      );
    }

    const buildingPoints = footprintPoints.filter(
      (point) => point.classification === BUILDING_CLASSIFICATION,
    );
    const usablePoints =
      buildingPoints.length >= 30
        ? buildingPoints
        : footprintPoints.filter(
            (point) => !CLASSIFICATIONS_TO_EXCLUDE.has(point.classification),
          );
    if (usablePoints.length < 30) {
      throw new Error(
        'LiDAR returns are insufficient to estimate a roof plane.',
      );
    }

    const roofPoints = this.selectRoofPoints(usablePoints);
    const roofSamples = roofPoints.map((point) => {
      const [lng, lat] = proj4(projection, 'EPSG:4326', [point.x, point.y]);
      const [mx, my] = proj4('EPSG:4326', 'EPSG:3857', [lng, lat]);

      return {
        ...point,
        mx,
        my,
      };
    });
    const { debugImages, roofPanels } = await this.segmentRoofPlanes(
      roofSamples,
      inferredOutlineRing,
      projection,
      detectionOptions,
    );
    const dominantPlane =
      roofPanels[0] ?? this.fitDominantRoofPlane(roofPoints);
    const roofElevation = this.percentile(
      roofPoints.map((point) => point.z),
      0.9,
    );
    const groundElevation = this.percentile(
      footprintPoints.map((point) => point.z),
      0.05,
    );

    return {
      buildingHeightMeters: Number(
        (roofElevation - groundElevation).toFixed(2),
      ),
      buildingPointCount: buildingPoints.length,
      confidence: this.scoreConfidence(dominantPlane, roofPoints.length),
      footprintPointCount: footprintPoints.length,
      groundElevationMeters: Number(groundElevation.toFixed(2)),
      inferredRoofOutline: inferredOutlineRing,
      roofElevationMeters: Number(roofElevation.toFixed(2)),
      roofPlane: dominantPlane,
      roofPanels,
      roofPointCount: roofPoints.length,
      totalRoofAreaSqm: Number(
        roofPanels.reduce((sum, panel) => sum + panel.areaSqm, 0).toFixed(1),
      ),
      tuning: this.normalizeDetectionOptions(detectionOptions),
      debugImages,
    };
  }

  private async loadBuildingFootprint(
    lat: number,
    lng: number,
  ): Promise<BuildingFootprint> {
    const query = `[out:json][timeout:25];way(around:25,${lat},${lng})["building"];out geom;`;
    const url = `${OVERPASS_URL}?data=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'lidar-map-viewer/0.0.1',
      },
    });
    if (!response.ok) {
      throw new Error(`Overpass request failed with ${response.status}`);
    }

    const payload = (await response.json()) as {
      elements?: Array<{
        geometry?: Array<{ lat: number; lon: number }>;
        id: number;
        tags?: Record<string, string>;
      }>;
    };
    const candidates = (payload.elements ?? []).filter(
      (element) => element.geometry?.length,
    );
    if (candidates.length === 0) {
      throw new Error('No building footprint was found near this address.');
    }

    const selected =
      candidates.find((candidate) =>
        this.pointInPolygon(
          candidate.geometry!.map((point) => [point.lon, point.lat]),
          [lng, lat],
        ),
      ) ?? candidates[0];

    return {
      id: selected.id,
      ring: selected.geometry!.map((point) => ({
        lat: point.lat,
        lng: point.lon,
      })),
      tags: selected.tags ?? {},
    };
  }

  private async loadHierarchyNodes(
    downloadUrl: string,
    copc: Awaited<ReturnType<typeof Copc.create>>,
  ) {
    const nodes: Record<
      string,
      {
        pointCount: number;
        pointDataLength: number;
        pointDataOffset: number;
      }
    > = {};
    const pendingPages = [copc.info.rootHierarchyPage];

    while (pendingPages.length > 0) {
      const page = pendingPages.pop();
      if (!page) {
        continue;
      }

      const subtree = await Copc.loadHierarchyPage(downloadUrl, page);
      Object.assign(nodes, subtree.nodes);
      pendingPages.push(
        ...Object.values(subtree.pages).filter(
          (
            candidate,
          ): candidate is { pageLength: number; pageOffset: number } =>
            Boolean(candidate),
        ),
      );
    }

    return nodes;
  }

  private findIntersectingLeafKeys(
    cube: [number, number, number, number, number, number],
    nodes: Record<
      string,
      {
        pointCount: number;
        pointDataLength: number;
        pointDataOffset: number;
      }
    >,
    footprintBBox: { maxX: number; maxY: number; minX: number; minY: number },
  ) {
    const keys = Object.keys(nodes);
    const keySet = new Set(keys);

    return keys
      .filter((key) => nodes[key]!.pointCount > 0)
      .filter((key) => this.isLeafNode(key, keySet))
      .filter((key) => {
        const [depth, x, y, z] = this.parseKey(key);
        const bounds = Bounds.stepTo(cube, [depth, x, y, z]);

        return this.intersects2d(
          {
            maxX: bounds[3],
            maxY: bounds[4],
            minX: bounds[0],
            minY: bounds[1],
          },
          footprintBBox,
        );
      });
  }

  private async loadBufferedPoints(
    downloadUrl: string,
    copc: Awaited<ReturnType<typeof Copc.create>>,
    nodes: Record<
      string,
      {
        pointCount: number;
        pointDataLength: number;
        pointDataOffset: number;
      }
    >,
    keys: string[],
    footprintBBox: { maxX: number; maxY: number; minX: number; minY: number },
  ): Promise<BufferedPointLoad> {
    const points: Point[] = [];
    const bufferedBbox = {
      maxX: footprintBBox.maxX + 8,
      maxY: footprintBBox.maxY + 8,
      minX: footprintBBox.minX - 8,
      minY: footprintBBox.minY - 8,
    };

    for (const key of keys) {
      const node = nodes[key];
      if (!node) {
        continue;
      }

      const view = await Copc.loadPointDataView(downloadUrl, copc, node, {
        include: ['X', 'Y', 'Z', 'Classification'],
      });
      const getX = view.getter('X');
      const getY = view.getter('Y');
      const getZ = view.getter('Z');
      const getClassification = view.getter('Classification');

      for (let index = 0; index < view.pointCount; index += 1) {
        const point = {
          classification: getClassification(index),
          x: getX(index),
          y: getY(index),
          z: getZ(index),
        };

        if (
          point.x >= bufferedBbox.minX &&
          point.x <= bufferedBbox.maxX &&
          point.y >= bufferedBbox.minY &&
          point.y <= bufferedBbox.maxY
        ) {
          points.push(point);
        }
      }
    }

    return {
      bbox: bufferedBbox,
      points,
    };
  }

  private inferRoofOutline(points: Point[], projectedFootprint: number[][]) {
    const usablePoints = points.filter(
      (point) => !CLASSIFICATIONS_TO_EXCLUDE.has(point.classification),
    );
    if (usablePoints.length < 80) {
      return undefined;
    }

    const groundElevation = this.percentile(
      usablePoints.map((point) => point.z),
      0.08,
    );
    const elevatedPoints = usablePoints.filter(
      (point) => point.z >= groundElevation + 2,
    );
    if (elevatedPoints.length < 40) {
      return undefined;
    }

    const footprintBbox = this.projectedBbox(projectedFootprint);
    const bufferedBbox = {
      maxX: footprintBbox.maxX + 8,
      maxY: footprintBbox.maxY + 8,
      minX: footprintBbox.minX - 8,
      minY: footprintBbox.minY - 8,
    };
    const cellSize = 0.8;
    const occupied = new Set<string>();

    for (const point of elevatedPoints) {
      const cellX = Math.floor((point.x - bufferedBbox.minX) / cellSize);
      const cellY = Math.floor((point.y - bufferedBbox.minY) / cellSize);
      occupied.add(`${cellX}:${cellY}`);
    }

    const components = this.connectedCellComponents(occupied);
    if (components.length === 0) {
      return undefined;
    }

    const centroid = this.polygonCentroid(projectedFootprint);
    const centroidKey = `${Math.floor((centroid[0] - bufferedBbox.minX) / cellSize)}:${Math.floor((centroid[1] - bufferedBbox.minY) / cellSize)}`;
    const targetComponent =
      components.find((component) => component.has(centroidKey)) ??
      components.sort((left, right) => right.size - left.size)[0];
    const traced = this.traceCellBoundary(
      targetComponent,
      bufferedBbox,
      cellSize,
    );
    if (!traced || traced.length < 4) {
      return undefined;
    }

    const simplified = this.ensureClosedRing(
      this.simplifyAxisAlignedRing(traced),
    );
    const area = this.polygonArea(simplified);
    const footprintArea = this.polygonArea(
      this.ensureClosedRing(projectedFootprint),
    );

    if (area < 20 || area < footprintArea * 0.15 || area > footprintArea * 3.5) {
      return undefined;
    }

    return simplified;
  }

  private selectRoofPoints(points: Point[]) {
    const roofFloor =
      this.percentile(
        points.map((point) => point.z),
        0.65,
      ) - 0.4;
    const roofPoints = points.filter((point) => point.z >= roofFloor);

    return roofPoints.length >= 30 ? roofPoints : points;
  }

  private async segmentRoofPlanes(
    points: RoofSample[],
    footprintRing: Array<{ lat: number; lng: number }>,
    projection: string,
    detectionOptions: DetectionOptions,
  ) {
    const mercatorRing = this.ensureClosedRing(
      footprintRing.map(({ lng, lat }) =>
        proj4('EPSG:4326', 'EPSG:3857', [lng, lat]),
      ),
    );
    const imageryAnalysis = await this.detectRoofSplitLines(
      footprintRing,
      detectionOptions,
    );
    const candidateLines = imageryAnalysis.lines;
    const panels = [
      {
        points,
        ring: mercatorRing,
      },
    ];

    for (const line of candidateLines) {
      let bestSplit:
        | {
            children: Array<{ points: RoofSample[]; ring: number[][] }>;
            index: number;
            score: number;
          }
        | undefined;

      for (let index = 0; index < panels.length; index += 1) {
        const candidate = this.evaluatePolygonSplit(panels[index], line);
        if (!candidate) {
          continue;
        }

        if (!bestSplit || candidate.score > bestSplit.score) {
          bestSplit = {
            children: candidate.children,
            index,
            score: candidate.score,
          };
        }
      }

      if (!bestSplit) {
        continue;
      }

      panels.splice(bestSplit.index, 1, ...bestSplit.children);
      if (panels.length >= 6) {
        break;
      }
    }

    const roofPanels = panels
      .map((panel) => this.buildRoofPanel(panel.ring, panel.points, projection))
      .filter((panel): panel is RoofPanel => Boolean(panel));

    return {
      debugImages: imageryAnalysis.debugImages,
      roofPanels: roofPanels.sort((left, right) => right.areaSqm - left.areaSqm),
    };
  }

  private async detectRoofSplitLines(
    footprintRing: Array<{ lat: number; lng: number }>,
    detectionOptions: DetectionOptions,
  ) {
    try {
      const options = this.normalizeDetectionOptions(detectionOptions);
      const mercatorRing = this.ensureClosedRing(
        footprintRing.map(({ lng, lat }) =>
          proj4('EPSG:4326', 'EPSG:3857', [lng, lat]),
        ),
      );
      const imageCrop = await this.fetchTorontoOrthophoto(mercatorRing);
      const image = decode(imageCrop.buffer);
      const grey = image.grey();
      const contrast = grey
        .gaussianBlur({ sigma: 1.2 })
        .increaseContrast({ uniform: true });
      const denoised = contrast.medianFilter({ cellSize: 3 });
      const seamMask = denoised.threshold({
        threshold: Math.max(68, denoised.mean()[0] + options.seamOffset) / 255,
      });
      const edges = cannyEdgeDetector(grey, {
        highThreshold: options.cannyHigh,
        lowThreshold: options.cannyLow,
      });
      const angleInfo = this.dominantRoofAngles(mercatorRing);
      const dominantAngles = angleInfo.angles;
      const edgePoints: number[][] = [];
      const seamPixels = new Set<number>();
      const roofMaskPixels = new Set<number>();

      for (let y = 0; y < edges.height; y += 1) {
        for (let x = 0; x < edges.width; x += 1) {
          const projected = this.pixelToMercator(x, y, imageCrop);
          const index = y * edges.width + x;
          if (
            !this.pointInPolygon(mercatorRing, projected) ||
            this.distanceToRing(mercatorRing, projected) <
              options.boundaryMarginMeters
          ) {
            continue;
          }
          roofMaskPixels.add(index);

          const isEdge = edges.getBit(x, y) === 1;
          const isDarkSeam = seamMask.getBit(x, y) === 1;
          const useEdge =
            options.edgeMethod === 'canny' || options.edgeMethod === 'hybrid';
          const useSeam =
            options.edgeMethod === 'seam' || options.edgeMethod === 'hybrid';
          if ((!useEdge || !isEdge) && (!useSeam || !isDarkSeam)) {
            continue;
          }

          if (isDarkSeam) {
            seamPixels.add(index);
          }
          edgePoints.push(projected);
        }
      }

      if (edgePoints.length < 40) {
        return {
          debugImages: await this.buildDebugImages(
            imageCrop,
            mercatorRing,
            grey,
            contrast,
            denoised,
            edges,
            seamMask,
            seamPixels,
            roofMaskPixels,
            [],
          ),
          lines: [],
        };
      }

      const lines = this.houghLines(
        edgePoints,
        dominantAngles,
        angleInfo.diagonalAngles,
        mercatorRing,
      );

      return {
        debugImages: await this.buildDebugImages(
          imageCrop,
          mercatorRing,
          grey,
          contrast,
          denoised,
          edges,
          seamMask,
          seamPixels,
          roofMaskPixels,
          lines,
        ),
        lines,
      };
    } catch {
      return {
        debugImages: undefined,
        lines: [],
      };
    }
  }

  private async fetchTorontoOrthophoto(mercatorRing: number[][]) {
    const bbox = this.projectedBbox(mercatorRing);
    const paddedBbox = {
      maxX: bbox.maxX + 4,
      maxY: bbox.maxY + 4,
      minX: bbox.minX - 4,
      minY: bbox.minY - 4,
    };
    const params = new URLSearchParams({
      bbox: [
        paddedBbox.minX,
        paddedBbox.minY,
        paddedBbox.maxX,
        paddedBbox.maxY,
      ].join(','),
      bboxSR: '3857',
      imageSR: '3857',
      size: '768,768',
      format: 'png32',
      transparent: 'false',
      f: 'json',
    });
    const response = await fetch(`${TORONTO_ORTHO_URL}?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`Orthophoto request failed with ${response.status}`);
    }

    const payload = (await response.json()) as {
      error?: { message?: string };
      href?: string;
    };
    if (!payload.href) {
      throw new Error(payload.error?.message ?? 'Orthophoto request failed');
    }

    const imageResponse = await fetch(payload.href);
    if (!imageResponse.ok) {
      throw new Error(
        `Orthophoto image download failed with ${imageResponse.status}`,
      );
    }

    return {
      bbox: paddedBbox,
      buffer: Buffer.from(await imageResponse.arrayBuffer()),
      height: 768,
      width: 768,
    };
  }

  private dominantRoofAngles(mercatorRing: number[][]) {
    let bestEdge = {
      angleDegrees: 0,
      length: 0,
    };

    for (let index = 0; index < mercatorRing.length - 1; index += 1) {
      const [x1, y1] = mercatorRing[index];
      const [x2, y2] = mercatorRing[index + 1];
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (length > bestEdge.length) {
        bestEdge = {
          angleDegrees:
            (((Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI) + 360) % 180,
          length,
        };
      }
    }

    const diagonalAngles = [
      (bestEdge.angleDegrees + 45) % 180,
      (bestEdge.angleDegrees + 135) % 180,
    ];
    const candidateAngles = [
      bestEdge.angleDegrees,
      (bestEdge.angleDegrees + 90) % 180,
      ...diagonalAngles,
      0,
      15,
      30,
      45,
      60,
      75,
      90,
      105,
      120,
      135,
      150,
      165,
    ];

    return {
      angles: [
        ...new Set(candidateAngles.map((angle) => (angle + 180) % 180)),
      ],
      diagonalAngles,
    };
  }

  private pixelToMercator(
    pixelX: number,
    pixelY: number,
    imageCrop: {
      bbox: { maxX: number; maxY: number; minX: number; minY: number };
      height: number;
      width: number;
    },
  ): [number, number] {
    const x =
      imageCrop.bbox.minX +
      (pixelX / (imageCrop.width - 1)) *
        (imageCrop.bbox.maxX - imageCrop.bbox.minX);
    const y =
      imageCrop.bbox.maxY -
      (pixelY / (imageCrop.height - 1)) *
        (imageCrop.bbox.maxY - imageCrop.bbox.minY);

    return [x, y];
  }

  private houghLines(
    points: number[][],
    dominantAngles: number[],
    diagonalAngles: number[],
    footprintRing: number[][],
  ) {
    const bbox = this.projectedBbox(footprintRing);
    const diagonal = Math.hypot(bbox.maxX - bbox.minX, bbox.maxY - bbox.minY);
    const rhoStep = 0.35;
    const binMap = new Map<
      string,
      { angleDegrees: number; rho: number; score: number; support: number }
    >();
    const sampledPoints =
      points.length > 5000 ? points.filter((_, index) => index % 3 === 0) : points;

    for (const baseAngle of dominantAngles) {
      for (let angleOffset = -12; angleOffset <= 12; angleOffset += 2) {
        const angleDegrees = (baseAngle + angleOffset + 180) % 180;
        const radians = (angleDegrees * Math.PI) / 180;
        const nx = -Math.sin(radians);
        const ny = Math.cos(radians);

        for (const [x, y] of sampledPoints) {
          const rho = nx * x + ny * y;
          const bin = Math.round((rho + diagonal) / rhoStep);
          const key = `${angleDegrees}:${bin}`;
          const diagonalBoost =
            Math.min(
              ...diagonalAngles.map((candidate) =>
                Math.min(
                  Math.abs(candidate - angleDegrees),
                  180 - Math.abs(candidate - angleDegrees),
                ),
              ),
            ) <= 10
              ? 1.35
              : 0.82;
          const current = binMap.get(key);
          if (current) {
            current.score += diagonalBoost;
            current.support += 1;
          } else {
            binMap.set(key, {
              angleDegrees,
              rho: bin * rhoStep - diagonal,
              score: diagonalBoost,
              support: 1,
            });
          }
        }
      }
    }

    return [...binMap.values()]
      .filter((candidate) => candidate.support >= 18)
      .sort((left, right) => right.score - left.score)
      .map((candidate) => {
        const radians = (candidate.angleDegrees * Math.PI) / 180;
        const nx = -Math.sin(radians);
        const ny = Math.cos(radians);

        return {
          angleDegrees: candidate.angleDegrees,
          d: -candidate.rho,
          nx,
          ny,
          support: candidate.support,
        };
      })
      .filter((candidate, index, candidates) => {
        return !candidates.slice(0, index).some((previous) => {
          return (
            Math.abs(previous.angleDegrees - candidate.angleDegrees) < 4 &&
            Math.abs(previous.d - candidate.d) < 1.2
          );
        });
      })
      .slice(0, 12);
  }

  private async buildDebugImages(
    imageCrop: {
      bbox: { maxX: number; maxY: number; minX: number; minY: number };
      buffer: Buffer;
      height: number;
      width: number;
    },
    footprintRing: number[][],
    grey: { getValue: (column: number, row: number, channel: number) => number; height: number; width: number },
    contrast: { getValue: (column: number, row: number, channel: number) => number; height: number; width: number },
    denoised: { getValue: (column: number, row: number, channel: number) => number; height: number; width: number },
    edges: { getBit: (column: number, row: number) => number; height: number; width: number },
    seamMask: { getBit: (column: number, row: number) => number; height: number; width: number },
    seamPixels: Set<number>,
    roofMaskPixels: Set<number>,
    lines: SplitLine[],
  ) {
    const edgeOverlay = Buffer.alloc(imageCrop.width * imageCrop.height * 4, 0);

    for (let y = 0; y < imageCrop.height; y += 1) {
      for (let x = 0; x < imageCrop.width; x += 1) {
        const index = y * imageCrop.width + x;
        const isEdge = edges.getBit(x, y) === 1;
        const isSeam = seamPixels.has(index);
        if (!isEdge && !isSeam) {
          continue;
        }

        const offset = index * 4;
        if (isSeam) {
          edgeOverlay[offset] = 0;
          edgeOverlay[offset + 1] = 220;
          edgeOverlay[offset + 2] = 255;
          edgeOverlay[offset + 3] = 210;
        }
        if (isEdge) {
          edgeOverlay[offset] = 255;
          edgeOverlay[offset + 1] = 64;
          edgeOverlay[offset + 2] = 48;
          edgeOverlay[offset + 3] = 255;
        }
      }
    }

    const footprintSvg = this.buildLineOverlaySvg(
      imageCrop,
      footprintRing,
      lines,
    );
    const edgeImage = await sharp(imageCrop.buffer)
      .composite([
        {
          input: edgeOverlay,
          raw: {
            channels: 4,
            height: imageCrop.height,
            width: imageCrop.width,
          },
        },
        {
          input: Buffer.from(footprintSvg),
        },
      ])
      .png()
      .toBuffer();
    const orthophotoImage = await sharp(imageCrop.buffer)
      .composite([
        {
          input: Buffer.from(
            this.buildLineOverlaySvg(imageCrop, footprintRing, []),
          ),
        },
      ])
      .png()
      .toBuffer();
    const steps = [
      {
        imageDataUrl: `data:image/png;base64,${imageCrop.buffer.toString('base64')}`,
        label: 'Raw crop',
      },
      {
        imageDataUrl: await this.encodeGrayscalePng(
          imageCrop.width,
          imageCrop.height,
          (x, y) => grey.getValue(x, y, 0),
        ),
        label: '1. Grayscale',
      },
      {
        imageDataUrl: await this.encodeGrayscalePng(
          imageCrop.width,
          imageCrop.height,
          (x, y) => contrast.getValue(x, y, 0),
        ),
        label: '2. Contrast + blur',
      },
      {
        imageDataUrl: await this.encodeGrayscalePng(
          imageCrop.width,
          imageCrop.height,
          (x, y) => denoised.getValue(x, y, 0),
        ),
        label: '3. Median denoise',
      },
      {
        imageDataUrl: await this.encodeBinaryMaskPng(
          imageCrop.width,
          imageCrop.height,
          (x, y) => seamMask.getBit(x, y) === 1 && roofMaskPixels.has(y * imageCrop.width + x),
          [0, 220, 255, 255],
        ),
        label: '4. Dark seam mask',
      },
      {
        imageDataUrl: await this.encodeOverlayPng(
          imageCrop.width,
          imageCrop.height,
          (x, y) => denoised.getValue(x, y, 0),
          (x, y) =>
            edges.getBit(x, y) === 1 &&
            roofMaskPixels.has(y * imageCrop.width + x),
          [255, 64, 48, 255],
        ),
        label: '5. Canny edges',
      },
      {
        imageDataUrl: `data:image/png;base64,${edgeImage.toString('base64')}`,
        label: '6. Final overlay',
      },
    ];

    return {
      candidateLineCount: lines.length,
      edgeImageDataUrl: `data:image/png;base64,${edgeImage.toString('base64')}`,
      orthophotoImageDataUrl: `data:image/png;base64,${orthophotoImage.toString('base64')}`,
      steps,
    };
  }

  private normalizeDetectionOptions(options: DetectionOptions) {
    const boundaryMarginMeters = this.clampNumber(
      options.boundaryMarginMeters,
      0,
      12,
      3.5,
    );
    const cannyLow = this.clampNumber(options.cannyLow, 0, 255, 25);
    const cannyHigh = this.clampNumber(
      options.cannyHigh,
      cannyLow,
      255,
      60,
    );
    const seamOffset = this.clampNumber(options.seamOffset, -100, 100, -34);
    const edgeMethod =
      options.edgeMethod === 'canny' ||
      options.edgeMethod === 'seam' ||
      options.edgeMethod === 'hybrid'
        ? options.edgeMethod
        : 'hybrid';

    return {
      boundaryMarginMeters,
      cannyHigh,
      cannyLow,
      edgeMethod,
      seamOffset,
    };
  }

  private clampNumber(
    value: number | undefined,
    min: number,
    max: number,
    fallback: number,
  ) {
    if (value === undefined || Number.isNaN(value) || !Number.isFinite(value)) {
      return fallback;
    }

    return Math.min(Math.max(value, min), max);
  }

  private async encodeGrayscalePng(
    width: number,
    height: number,
    valueAt: (x: number, y: number) => number,
  ) {
    return this.encodeRgbPng(width, height, (x, y) => {
      const value = Math.max(0, Math.min(255, Math.round(valueAt(x, y))));
      return [value, value, value, 255];
    });
  }

  private async encodeBinaryMaskPng(
    width: number,
    height: number,
    isOn: (x: number, y: number) => boolean,
    color: [number, number, number, number],
  ) {
    return this.encodeRgbPng(width, height, (x, y) => {
      if (!isOn(x, y)) {
        return [0, 0, 0, 255];
      }

      return color;
    });
  }

  private async encodeOverlayPng(
    width: number,
    height: number,
    baseValueAt: (x: number, y: number) => number,
    isOn: (x: number, y: number) => boolean,
    color: [number, number, number, number],
  ) {
    return this.encodeRgbPng(width, height, (x, y) => {
      const value = Math.max(0, Math.min(255, Math.round(baseValueAt(x, y))));
      if (!isOn(x, y)) {
        return [value, value, value, 255];
      }

      const alpha = color[3] / 255;
      return [
        Math.round(value * (1 - alpha) + color[0] * alpha),
        Math.round(value * (1 - alpha) + color[1] * alpha),
        Math.round(value * (1 - alpha) + color[2] * alpha),
        255,
      ];
    });
  }

  private async encodeRgbPng(
    width: number,
    height: number,
    pixelAt: (
      x: number,
      y: number,
    ) => [number, number, number, number],
  ) {
    const buffer = Buffer.alloc(width * height * 4);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const [red, green, blue, alpha] = pixelAt(x, y);
        const offset = (y * width + x) * 4;
        buffer[offset] = red;
        buffer[offset + 1] = green;
        buffer[offset + 2] = blue;
        buffer[offset + 3] = alpha;
      }
    }

    const png = await sharp(buffer, {
      raw: {
        channels: 4,
        height,
        width,
      },
    })
      .png()
      .toBuffer();

    return `data:image/png;base64,${png.toString('base64')}`;
  }

  private buildLineOverlaySvg(
    imageCrop: {
      bbox: { maxX: number; maxY: number; minX: number; minY: number };
      height: number;
      width: number;
    },
    footprintRing: number[][],
    lines: SplitLine[],
  ) {
    const footprintPoints = footprintRing
      .map((point) => this.mercatorToPixel(point, imageCrop).join(','))
      .join(' ');
    const lineElements = lines
      .map((line) => {
        const segment = this.lineSegmentInBbox(line, imageCrop.bbox);
        if (!segment) {
          return '';
        }

        const [start, end] = segment.map((point) =>
          this.mercatorToPixel(point, imageCrop),
        );

        return `<line x1="${start[0].toFixed(1)}" y1="${start[1].toFixed(1)}" x2="${end[0].toFixed(1)}" y2="${end[1].toFixed(1)}" stroke="#fbbc04" stroke-width="2.5" stroke-opacity="0.9" />`;
      })
      .join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${imageCrop.width}" height="${imageCrop.height}" viewBox="0 0 ${imageCrop.width} ${imageCrop.height}"><polygon points="${footprintPoints}" fill="rgba(26,115,232,0.12)" stroke="#1a73e8" stroke-width="3" />${lineElements}</svg>`;
  }

  private mercatorToPixel(
    point: number[],
    imageCrop: {
      bbox: { maxX: number; maxY: number; minX: number; minY: number };
      height: number;
      width: number;
    },
  ) {
    const x =
      ((point[0] - imageCrop.bbox.minX) /
        (imageCrop.bbox.maxX - imageCrop.bbox.minX)) *
      imageCrop.width;
    const y =
      ((imageCrop.bbox.maxY - point[1]) /
        (imageCrop.bbox.maxY - imageCrop.bbox.minY)) *
      imageCrop.height;

    return [x, y];
  }

  private lineSegmentInBbox(
    line: SplitLine,
    bbox: { maxX: number; maxY: number; minX: number; minY: number },
  ) {
    const corners = [
      [
        [bbox.minX, bbox.minY],
        [bbox.maxX, bbox.minY],
      ],
      [
        [bbox.maxX, bbox.minY],
        [bbox.maxX, bbox.maxY],
      ],
      [
        [bbox.maxX, bbox.maxY],
        [bbox.minX, bbox.maxY],
      ],
      [
        [bbox.minX, bbox.maxY],
        [bbox.minX, bbox.minY],
      ],
    ];
    const intersections: number[][] = [];

    for (const [start, end] of corners) {
      const distanceStart = line.nx * start[0] + line.ny * start[1] + line.d;
      const distanceEnd = line.nx * end[0] + line.ny * end[1] + line.d;
      if (Math.abs(distanceStart) < 1e-6) {
        intersections.push(start);
      }
      if (distanceStart * distanceEnd > 0 || distanceStart === distanceEnd) {
        continue;
      }

      const ratio = distanceStart / (distanceStart - distanceEnd);
      intersections.push([
        start[0] + ratio * (end[0] - start[0]),
        start[1] + ratio * (end[1] - start[1]),
      ]);
    }

    const unique = intersections.filter((point, index) => {
      return !intersections.slice(0, index).some((candidate) => {
        return Math.hypot(candidate[0] - point[0], candidate[1] - point[1]) < 0.1;
      });
    });

    return unique.length >= 2 ? [unique[0], unique[1]] : undefined;
  }

  private evaluatePolygonSplit(
    panel: { points: RoofSample[]; ring: number[][] },
    line: SplitLine,
  ) {
    if (panel.points.length < 80) {
      return undefined;
    }

    const leftRing = this.clipPolygonWithHalfPlane(
      panel.ring,
      line,
      1,
    );
    const rightRing = this.clipPolygonWithHalfPlane(
      panel.ring,
      line,
      -1,
    );
    if (leftRing.length < 4 || rightRing.length < 4) {
      return undefined;
    }

    const leftArea = this.polygonArea(leftRing);
    const rightArea = this.polygonArea(rightRing);
    const parentArea = this.polygonArea(panel.ring);
    if (
      leftArea < 8 ||
      rightArea < 8 ||
      leftArea / parentArea < 0.18 ||
      rightArea / parentArea < 0.18
    ) {
      return undefined;
    }

    const leftPoints = panel.points.filter((point) =>
      this.pointInPolygon(leftRing, [point.mx, point.my]),
    );
    const rightPoints = panel.points.filter((point) =>
      this.pointInPolygon(rightRing, [point.mx, point.my]),
    );
    if (leftPoints.length < 35 || rightPoints.length < 35) {
      return undefined;
    }

    const parentPlane = this.leastSquaresPlane(panel.points);
    const leftPlane = this.leastSquaresPlane(leftPoints);
    const rightPlane = this.leastSquaresPlane(rightPoints);
    const weightedRmse =
      (leftPlane.rmseMeters * leftPoints.length +
        rightPlane.rmseMeters * rightPoints.length) /
      panel.points.length;
    const planeDivergence = this.planeAngleDegrees(leftPlane, rightPlane);
    const rmseGain = parentPlane.rmseMeters - weightedRmse;
    const score =
      rmseGain * 8 +
      Math.min(planeDivergence / 12, 1.2) +
      Math.min(line.support / 60, 1.5);

    if (
      rmseGain < 0.015 &&
      planeDivergence < 5 &&
      leftPlane.pitchDegrees < 5 &&
      rightPlane.pitchDegrees < 5
    ) {
      return undefined;
    }

    if (score < 0.65) {
      return undefined;
    }

    return {
      children: [
        {
          points: leftPoints,
          ring: leftRing,
        },
        {
          points: rightPoints,
          ring: rightRing,
        },
      ],
      score,
    };
  }

  private buildRoofPanel(
    mercatorRing: number[][],
    points: RoofSample[],
    projection: string,
  ) {
    if (points.length < 25 || mercatorRing.length < 4) {
      return undefined;
    }

    const refit = this.leastSquaresPlane(points);
    const ring = mercatorRing
      .slice(0, -1)
      .map(([mx, my]) => {
        const [lng, lat] = proj4('EPSG:3857', 'EPSG:4326', [mx, my]);
        return { lat, lng };
      });
    const areaSqm = this.polygonArea(mercatorRing);
    if (areaSqm < 6) {
      return undefined;
    }

    return {
      areaSqm: Number(areaSqm.toFixed(1)),
      aspectDegrees: Number(
        this.aspectFromSlope(refit.a, refit.b).toFixed(1),
      ),
      inlierCount: points.length,
      pitchDegrees: Number(refit.pitchDegrees.toFixed(2)),
      ring,
      rmseMeters: Number(refit.rmseMeters.toFixed(3)),
    };
  }

  private clipPolygonWithHalfPlane(
    ring: number[][],
    line: SplitLine,
    keepSign: 1 | -1,
  ) {
    const source = this.ensureClosedRing(ring);
    const clipped: number[][] = [];

    for (let index = 0; index < source.length - 1; index += 1) {
      const current = source[index];
      const next = source[index + 1];
      const currentDistance =
        keepSign * (line.nx * current[0] + line.ny * current[1] + line.d);
      const nextDistance =
        keepSign * (line.nx * next[0] + line.ny * next[1] + line.d);
      const currentInside = currentDistance >= -1e-6;
      const nextInside = nextDistance >= -1e-6;

      if (currentInside) {
        clipped.push(current);
      }

      if (currentInside !== nextInside) {
        const ratio = currentDistance / (currentDistance - nextDistance);
        clipped.push([
          current[0] + ratio * (next[0] - current[0]),
          current[1] + ratio * (next[1] - current[1]),
        ]);
      }
    }

    if (clipped.length < 3) {
      return [];
    }

    return this.ensureClosedRing(this.deduplicateRing(clipped));
  }

  private ensureClosedRing(ring: number[][]) {
    if (ring.length === 0) {
      return ring;
    }

    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      return ring;
    }

    return [...ring, [...first]];
  }

  private deduplicateRing(ring: number[][]) {
    const result: number[][] = [];

    for (const point of ring) {
      const previous = result.at(-1);
      if (!previous || Math.hypot(previous[0] - point[0], previous[1] - point[1]) > 0.05) {
        result.push(point);
      }
    }

    return result;
  }

  private distanceToRing(ring: number[][], point: [number, number]) {
    let best = Number.POSITIVE_INFINITY;

    for (let index = 0; index < ring.length - 1; index += 1) {
      best = Math.min(
        best,
        this.distanceToSegment(point, ring[index], ring[index + 1]),
      );
    }

    return best;
  }

  private distanceToSegment(
    point: [number, number],
    start: number[],
    end: number[],
  ) {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    if (dx === 0 && dy === 0) {
      return Math.hypot(point[0] - start[0], point[1] - start[1]);
    }

    const t = Math.max(
      0,
      Math.min(
        1,
        ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) /
          (dx * dx + dy * dy),
      ),
    );
    const px = start[0] + t * dx;
    const py = start[1] + t * dy;

    return Math.hypot(point[0] - px, point[1] - py);
  }

  private planeAngleDegrees(
    left: { a: number; b: number },
    right: { a: number; b: number },
  ) {
    const leftNormal = this.normalFromPlane(left.a, left.b);
    const rightNormal = this.normalFromPlane(right.a, right.b);
    const dot =
      leftNormal[0] * rightNormal[0] +
      leftNormal[1] * rightNormal[1] +
      leftNormal[2] * rightNormal[2];

    return (Math.acos(Math.min(1, Math.max(-1, dot))) * 180) / Math.PI;
  }

  private normalFromPlane(a: number, b: number) {
    const nx = -a;
    const ny = -b;
    const nz = 1;
    const magnitude = Math.hypot(nx, ny, nz);

    return [nx / magnitude, ny / magnitude, nz / magnitude];
  }

  private findBestPlane(points: Point[]) {
    let bestPlane:
      | {
          inliers: Point[];
          plane: { d: number; nx: number; ny: number; nz: number };
        }
      | undefined;

    for (let iteration = 0; iteration < 140; iteration += 1) {
      const sample = this.sampleThree(points);
      const candidate = this.planeFromThreePoints(
        sample[0],
        sample[1],
        sample[2],
      );
      if (!candidate) {
        continue;
      }

      const candidatePitch = this.pitchFromNormal(candidate);
      if (candidatePitch < 0.5 || candidatePitch > 75) {
        continue;
      }

      const inliers = points.filter(
        (point) => this.pointPlaneDistance(candidate, point) < 0.18,
      );
      if (!bestPlane || inliers.length > bestPlane.inliers.length) {
        bestPlane = {
          inliers,
          plane: candidate,
        };
      }
    }

    return bestPlane;
  }

  private fitDominantRoofPlane(points: Point[]): RoofPlane {
    const bestPlane = this.findBestPlane(points);
    const inliers = bestPlane?.inliers?.length ? bestPlane.inliers : points;
    const refit = this.leastSquaresPlane(inliers);

    return {
      aspectDegrees: Number(this.aspectFromSlope(refit.a, refit.b).toFixed(1)),
      inlierCount: inliers.length,
      pitchDegrees: Number(refit.pitchDegrees.toFixed(2)),
      rmseMeters: Number(refit.rmseMeters.toFixed(3)),
    };
  }

  private leastSquaresPlane(points: Point[]) {
    const designMatrix = new Matrix(
      points.map((point) => [point.x, point.y, 1]),
    );
    const target = Matrix.columnVector(points.map((point) => point.z));
    const coefficients = inverse(designMatrix.transpose().mmul(designMatrix))
      .mmul(designMatrix.transpose())
      .mmul(target)
      .to1DArray();
    const [a, b, c] = coefficients;
    const pitchDegrees = Math.atan(Math.sqrt(a * a + b * b)) * (180 / Math.PI);
    const rmseMeters = Math.sqrt(
      points.reduce((sum, point) => {
        const predicted = a * point.x + b * point.y + c;
        return sum + (predicted - point.z) ** 2;
      }, 0) / points.length,
    );

    return {
      a,
      b,
      pitchDegrees,
      rmseMeters,
    };
  }

  private planeFromThreePoints(first: Point, second: Point, third: Point) {
    const ux = second.x - first.x;
    const uy = second.y - first.y;
    const uz = second.z - first.z;
    const vx = third.x - first.x;
    const vy = third.y - first.y;
    const vz = third.z - first.z;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const magnitude = Math.sqrt(nx ** 2 + ny ** 2 + nz ** 2);

    if (!Number.isFinite(magnitude) || magnitude < 1e-9) {
      return undefined;
    }

    return {
      d:
        -(nx / magnitude) * first.x -
        (ny / magnitude) * first.y -
        (nz / magnitude) * first.z,
      nx: nx / magnitude,
      ny: ny / magnitude,
      nz: nz / magnitude,
    };
  }

  private pointPlaneDistance(
    plane: { d: number; nx: number; ny: number; nz: number },
    point: Point,
  ) {
    return Math.abs(
      plane.nx * point.x + plane.ny * point.y + plane.nz * point.z + plane.d,
    );
  }

  private sampleThree(points: Point[]) {
    const sample: Point[] = [];

    while (sample.length < 3) {
      const point = points[Math.floor(Math.random() * points.length)];
      if (!sample.includes(point)) {
        sample.push(point);
      }
    }

    return sample;
  }

  private pitchFromNormal(normal: { nx: number; ny: number; nz: number }) {
    return (
      Math.atan(
        Math.sqrt(normal.nx ** 2 + normal.ny ** 2) / Math.abs(normal.nz),
      ) *
      (180 / Math.PI)
    );
  }

  private aspectFromSlope(a: number, b: number) {
    return ((Math.atan2(-a, -b) * 180) / Math.PI + 360) % 360;
  }

  private percentile(values: number[], percentile: number) {
    const sorted = [...values].sort((left, right) => left - right);
    const index = Math.min(
      sorted.length - 1,
      Math.max(0, Math.floor((sorted.length - 1) * percentile)),
    );

    return sorted[index];
  }

  private scoreConfidence(plane: RoofPlane, roofPointCount: number) {
    if (
      plane.rmseMeters < 0.18 &&
      plane.inlierCount > 150 &&
      roofPointCount > 300
    ) {
      return 'high';
    }

    if (
      plane.rmseMeters < 0.35 &&
      plane.inlierCount > 60 &&
      roofPointCount > 100
    ) {
      return 'medium';
    }

    return 'low';
  }

  private convexHull(points: number[][]) {
    if (points.length <= 3) {
      return points;
    }

    const sorted = [...points].sort((left, right) =>
      left[0] === right[0] ? left[1] - right[1] : left[0] - right[0],
    );
    const cross = (origin: number[], first: number[], second: number[]) =>
      (first[0] - origin[0]) * (second[1] - origin[1]) -
      (first[1] - origin[1]) * (second[0] - origin[0]);
    const lower: number[][] = [];

    for (const point of sorted) {
      while (
        lower.length >= 2 &&
        cross(lower.at(-2)!, lower.at(-1)!, point) <= 0
      ) {
        lower.pop();
      }
      lower.push(point);
    }

    const upper: number[][] = [];
    for (const point of [...sorted].reverse()) {
      while (
        upper.length >= 2 &&
        cross(upper.at(-2)!, upper.at(-1)!, point) <= 0
      ) {
        upper.pop();
      }
      upper.push(point);
    }

    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }

  private polygonArea(points: number[][]) {
    if (points.length < 3) {
      return 0;
    }

    let sum = 0;
    for (let index = 0; index < points.length; index += 1) {
      const [x1, y1] = points[index];
      const [x2, y2] = points[(index + 1) % points.length];
      sum += x1 * y2 - x2 * y1;
    }

    return Math.abs(sum) / 2;
  }

  private polygonCentroid(points: number[][]) {
    const closed = this.ensureClosedRing(points);
    let areaFactor = 0;
    let x = 0;
    let y = 0;

    for (let index = 0; index < closed.length - 1; index += 1) {
      const [x1, y1] = closed[index];
      const [x2, y2] = closed[index + 1];
      const cross = x1 * y2 - x2 * y1;
      areaFactor += cross;
      x += (x1 + x2) * cross;
      y += (y1 + y2) * cross;
    }

    if (Math.abs(areaFactor) < 1e-9) {
      return closed[0];
    }

    return [x / (3 * areaFactor), y / (3 * areaFactor)];
  }

  private connectedCellComponents(cells: Set<string>) {
    const components: Array<Set<string>> = [];
    const remaining = new Set(cells);
    const neighborOffsets = [
      [-1, -1],
      [-1, 0],
      [-1, 1],
      [0, -1],
      [0, 1],
      [1, -1],
      [1, 0],
      [1, 1],
    ];

    while (remaining.size > 0) {
      const seed = remaining.values().next().value as string;
      const component = new Set<string>();
      const queue = [seed];
      remaining.delete(seed);

      while (queue.length > 0) {
        const key = queue.pop()!;
        component.add(key);
        const [x, y] = key.split(':').map((value) => Number(value));

        for (const [dx, dy] of neighborOffsets) {
          const neighborKey = `${x + dx}:${y + dy}`;
          if (!remaining.has(neighborKey)) {
            continue;
          }

          remaining.delete(neighborKey);
          queue.push(neighborKey);
        }
      }

      components.push(component);
    }

    return components;
  }

  private traceCellBoundary(
    component: Set<string>,
    bbox: { maxX: number; maxY: number; minX: number; minY: number },
    cellSize: number,
  ) {
    const edges = new Map<string, string>();

    for (const key of component) {
      const [cellX, cellY] = key.split(':').map((value) => Number(value));
      const x0 = bbox.minX + cellX * cellSize;
      const y0 = bbox.minY + cellY * cellSize;
      const x1 = x0 + cellSize;
      const y1 = y0 + cellSize;
      const hasTop = component.has(`${cellX}:${cellY - 1}`);
      const hasRight = component.has(`${cellX + 1}:${cellY}`);
      const hasBottom = component.has(`${cellX}:${cellY + 1}`);
      const hasLeft = component.has(`${cellX - 1}:${cellY}`);

      if (!hasTop) {
        edges.set(`${x0},${y0}`, `${x1},${y0}`);
      }
      if (!hasRight) {
        edges.set(`${x1},${y0}`, `${x1},${y1}`);
      }
      if (!hasBottom) {
        edges.set(`${x1},${y1}`, `${x0},${y1}`);
      }
      if (!hasLeft) {
        edges.set(`${x0},${y1}`, `${x0},${y0}`);
      }
    }

    const start = edges.keys().next().value as string | undefined;
    if (!start) {
      return undefined;
    }

    const ring: number[][] = [];
    let current = start;
    const seen = new Set<string>();

    while (current && !seen.has(current)) {
      seen.add(current);
      ring.push(current.split(',').map((value) => Number(value)));
      current = edges.get(current) ?? '';
    }

    return ring.length >= 3 ? ring : undefined;
  }

  private simplifyAxisAlignedRing(ring: number[][]) {
    if (ring.length < 3) {
      return ring;
    }

    const simplified: number[][] = [];

    for (let index = 0; index < ring.length; index += 1) {
      const previous = ring[(index - 1 + ring.length) % ring.length];
      const current = ring[index];
      const next = ring[(index + 1) % ring.length];
      const sameX =
        Math.abs(previous[0] - current[0]) < 1e-6 &&
        Math.abs(current[0] - next[0]) < 1e-6;
      const sameY =
        Math.abs(previous[1] - current[1]) < 1e-6 &&
        Math.abs(current[1] - next[1]) < 1e-6;

      if (!sameX && !sameY) {
        simplified.push(current);
      }
    }

    return simplified;
  }

  private projectedBbox(points: number[][]) {
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);

    return {
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
      minX: Math.min(...xs),
      minY: Math.min(...ys),
    };
  }

  private parseKey(key: string) {
    return key.split('-').map((value) => Number(value)) as [
      number,
      number,
      number,
      number,
    ];
  }

  private isLeafNode(key: string, keys: Set<string>) {
    const [depth, x, y, z] = this.parseKey(key);

    for (let dx = 0; dx < 2; dx += 1) {
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dz = 0; dz < 2; dz += 1) {
          if (
            keys.has(`${depth + 1}-${x * 2 + dx}-${y * 2 + dy}-${z * 2 + dz}`)
          ) {
            return false;
          }
        }
      }
    }

    return true;
  }

  private intersects2d(
    left: { maxX: number; maxY: number; minX: number; minY: number },
    right: { maxX: number; maxY: number; minX: number; minY: number },
  ) {
    return !(
      left.maxX < right.minX ||
      left.minX > right.maxX ||
      left.maxY < right.minY ||
      left.minY > right.maxY
    );
  }

  private ringsContainPoint(
    rings: Array<Array<{ lat: number; lng: number }>>,
    point: { lat: number; lng: number },
  ) {
    return rings.some((ring) =>
      this.pointInPolygon(
        ring.map(({ lng, lat }) => [lng, lat]),
        [point.lng, point.lat],
      ),
    );
  }

  private pointInPolygon(ring: number[][], point: [number, number]) {
    let inside = false;

    for (
      let index = 0, previous = ring.length - 1;
      index < ring.length;
      previous = index++
    ) {
      const [x1, y1] = ring[index];
      const [x2, y2] = ring[previous];
      const intersects =
        y1 > point[1] !== y2 > point[1] &&
        point[0] < ((x2 - x1) * (point[1] - y1)) / (y2 - y1) + x1;

      if (intersects) {
        inside = !inside;
      }
    }

    return inside;
  }

  private extractHorizontalWkt(wkt?: string) {
    if (!wkt) {
      throw new Error(
        'The point cloud did not expose a coordinate reference system.',
      );
    }

    const start = wkt.indexOf('PROJCS[');
    const end = wkt.indexOf('],VERT_CS');

    return start >= 0 && end > start ? wkt.slice(start, end + 1) : wkt;
  }

  private tileRecencyScore(tile: {
    fileName: string;
    project: string;
    tileName: string;
  }) {
    const matches = [
      ...`${tile.project} ${tile.fileName} ${tile.tileName}`.matchAll(
        /(?:^|\D)(20\d{2})(?!\d)/g,
      ),
    ];
    if (!matches.length) {
      return 0;
    }

    return Math.max(...matches.map((match) => Number(match[1])));
  }

  private async queryArcGis<TAttributes>(
    url: string,
    options: {
      geometry?: BBox;
      outFields: string[];
      resultOffset?: number;
      resultRecordCount?: number;
      returnGeometry: boolean;
      where: string;
    },
  ): Promise<FeatureCollectionResponse<TAttributes>> {
    const params = new URLSearchParams({
      f: 'json',
      where: options.where,
      outFields: options.outFields.join(','),
      returnGeometry: options.returnGeometry ? 'true' : 'false',
      outSR: '4326',
      resultOffset: String(options.resultOffset ?? 0),
      resultRecordCount: String(options.resultRecordCount ?? 250),
    });

    if (options.geometry) {
      params.set('geometryType', 'esriGeometryEnvelope');
      params.set('spatialRel', 'esriSpatialRelIntersects');
      params.set(
        'geometry',
        JSON.stringify({
          xmin: options.geometry.minLng,
          ymin: options.geometry.minLat,
          xmax: options.geometry.maxLng,
          ymax: options.geometry.maxLat,
          spatialReference: {
            wkid: 4326,
          },
        }),
      );
      params.set('inSR', '4326');
    }

    const response = await fetch(`${url}?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`ArcGIS request failed with ${response.status}`);
    }

    const payload =
      (await response.json()) as FeatureCollectionResponse<TAttributes> & {
        error?: { message?: string };
      };

    if (payload.error) {
      throw new Error(payload.error.message ?? 'ArcGIS request failed');
    }

    return payload;
  }

  private buildWhereClause(filters: {
    downloadableOnly?: boolean;
    packageName?: string;
    project?: string;
  }) {
    const clauses = ['1=1'];

    if (filters.downloadableOnly) {
      clauses.push("Download IS NOT NULL AND Download <> ''");
    }

    if (filters.packageName) {
      clauses.push(`Package = '${this.escapeSqlLiteral(filters.packageName)}'`);
    }

    if (filters.project) {
      clauses.push(`Project = '${this.escapeSqlLiteral(filters.project)}'`);
    }

    return clauses.join(' AND ');
  }

  private escapeSqlLiteral(value: string) {
    return value.replace(/'/g, "''");
  }

  private toLngLatRings(rings?: number[][][]) {
    if (!rings) {
      return [];
    }

    return rings.map((ring) =>
      ring.map(([lng, lat]) => ({
        lng,
        lat,
      })),
    );
  }
}
