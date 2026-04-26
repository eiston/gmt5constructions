#!/usr/bin/env node

import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";

const TILE_INDEX_URL =
  "https://services1.arcgis.com/TJH5KDher0W13Kgo/arcgis/rest/services/OntarioClassifiedPC_LidarDerived_TileIndex/FeatureServer/0/query";
const DEFAULT_OUTPUT_DIR = join(process.cwd(), "downloads", "lidar");
const PAGE_SIZE = 2000;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(options.outputDir, { recursive: true });

  const tiles = await fetchTiles(options);
  const manifest = {
    generatedAt: new Date().toISOString(),
    source: TILE_INDEX_URL,
    filters: {
      package: options.packageName,
      project: options.project,
      bbox: options.bbox,
      limit: options.limit,
    },
    tileCount: tiles.length,
    tiles,
  };

  const manifestPath = join(options.outputDir, "manifest.json");
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Saved manifest to ${manifestPath}`);

  if (options.manifestOnly || options.dryRun) {
    console.log(`Resolved ${tiles.length} downloadable tiles.`);
    return;
  }

  const queue = tiles.slice(0, options.limit ?? tiles.length);
  await runConcurrent(queue, options.concurrency, (tile) =>
    downloadTile(tile, options.outputDir, options.skipExisting),
  );
}

async function fetchTiles(options) {
  const tiles = [];
  let offset = 0;

  while (true) {
    const params = new URLSearchParams({
      f: "json",
      where: buildWhereClause(options),
      outFields:
        "OBJECTID,TileName,FileName,Package,Download,FederalTileName,Project",
      returnGeometry: "false",
      resultOffset: String(offset),
      resultRecordCount: String(PAGE_SIZE),
    });

    if (options.bbox) {
      params.set("geometryType", "esriGeometryEnvelope");
      params.set("spatialRel", "esriSpatialRelIntersects");
      params.set(
        "geometry",
        JSON.stringify({
          xmin: options.bbox[0],
          ymin: options.bbox[1],
          xmax: options.bbox[2],
          ymax: options.bbox[3],
          spatialReference: { wkid: 4326 },
        }),
      );
      params.set("inSR", "4326");
    }

    const response = await fetch(`${TILE_INDEX_URL}?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`ArcGIS request failed with ${response.status}`);
    }

    const payload = await response.json();
    if (payload.error) {
      throw new Error(payload.error.message ?? "ArcGIS request failed");
    }

    const page = (payload.features ?? [])
      .map((feature) => feature.attributes)
      .filter((item) => item.Download)
      .map((item) => ({
        id: item.OBJECTID,
        tileName: item.TileName,
        fileName: item.FileName,
        package: item.Package,
        project: item.Project,
        federalTileName: item.FederalTileName,
        downloadUrl: item.Download,
      }));

    tiles.push(...page);

    if (
      page.length < PAGE_SIZE ||
      (options.limit && tiles.length >= options.limit) ||
      !payload.exceededTransferLimit
    ) {
      break;
    }

    offset += PAGE_SIZE;
  }

  return options.limit ? tiles.slice(0, options.limit) : tiles;
}

function buildWhereClause(options) {
  const clauses = ["Download IS NOT NULL AND Download <> ''"];

  if (options.packageName) {
    clauses.push(`Package = '${escapeSqlLiteral(options.packageName)}'`);
  }

  if (options.project) {
    clauses.push(`Project = '${escapeSqlLiteral(options.project)}'`);
  }

  return clauses.join(" AND ");
}

function escapeSqlLiteral(value) {
  return value.replace(/'/g, "''");
}

async function downloadTile(tile, outputDir, skipExisting) {
  const packageDir = join(outputDir, sanitizeName(tile.package));
  mkdirSync(packageDir, { recursive: true });
  const targetPath = join(
    packageDir,
    basename(new URL(tile.downloadUrl).pathname),
  );

  if (skipExisting && existsSync(targetPath)) {
    console.log(`Skipping existing ${targetPath}`);
    return;
  }

  const response = await fetch(tile.downloadUrl);
  if (!response.ok || !response.body) {
    throw new Error(`Failed to download ${tile.downloadUrl}`);
  }

  await pipeline(response.body, createWriteStream(targetPath));
  const fileStats = await stat(targetPath);
  console.log(
    `Downloaded ${tile.tileName} -> ${targetPath} (${formatBytes(fileStats.size)})`,
  );
}

async function runConcurrent(items, concurrency, worker) {
  const queue = [...items];
  const runners = Array.from(
    { length: Math.min(concurrency, items.length || 1) },
    async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (!next) {
          return;
        }

        await worker(next);
      }
    },
  );

  await Promise.all(runners);
}

function sanitizeName(value) {
  return value.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "");
}

function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;

  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }

  return `${value.toFixed(1)} ${units[index]}`;
}

function parseArgs(args) {
  const options = {
    outputDir: DEFAULT_OUTPUT_DIR,
    concurrency: 4,
    skipExisting: true,
    manifestOnly: false,
    dryRun: false,
    packageName: undefined,
    project: undefined,
    bbox: undefined,
    limit: undefined,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];

    switch (arg) {
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      case "--package":
        options.packageName = next;
        index += 1;
        break;
      case "--project":
        options.project = next;
        index += 1;
        break;
      case "--bbox":
        options.bbox = next.split(",").map((value) => Number(value.trim()));
        index += 1;
        break;
      case "--limit":
        options.limit = Number(next);
        index += 1;
        break;
      case "--concurrency":
        options.concurrency = Number(next);
        index += 1;
        break;
      case "--manifest-only":
        options.manifestOnly = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      case "--no-skip-existing":
        options.skipExisting = false;
        break;
      case "--help":
        printHelp();
        process.exit(0);
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (
    options.bbox &&
    (options.bbox.length !== 4 ||
      options.bbox.some((value) => Number.isNaN(value)))
  ) {
    throw new Error("Expected --bbox=minLng,minLat,maxLng,maxLat");
  }

  return options;
}

function printHelp() {
  console.log(
    `
Usage:
  node scripts/download-lidar-data.mjs [options]

Options:
  --output-dir <dir>      Destination folder for manifests and downloads
  --package <name>        Filter to a single package
  --project <name>        Filter to a single project
  --bbox <bbox>           minLng,minLat,maxLng,maxLat
  --limit <count>         Limit number of files
  --concurrency <count>   Parallel downloads (default: 4)
  --manifest-only         Save manifest.json without downloading files
  --dry-run               Resolve URLs without downloading files
  --no-skip-existing      Re-download files that already exist
  --help                  Show this help
`.trim(),
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
