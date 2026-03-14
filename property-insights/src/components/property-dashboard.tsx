"use client";

import { useEffect, useState, useTransition } from "react";
import { clsx } from "clsx";
import { GoogleSatelliteMap } from "@/components/google-satellite-map";
import { LeafletPreview } from "@/components/leaflet-preview";
import type { PropertyInsights } from "@/lib/types";

const DEFAULT_ADDRESS = "1600 Amphitheatre Parkway, Mountain View, CA";

type RequestState = {
  error: string | null;
  result: PropertyInsights | null;
};

const metricFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

function formatArea(value: number) {
  return `${metricFormatter.format(value)} sq m`;
}

export function PropertyDashboard() {
  const [address, setAddress] = useState(DEFAULT_ADDRESS);
  const [state, setState] = useState<RequestState>({ error: null, result: null });
  const [isPending, startTransition] = useTransition();

  async function lookupProperty(nextAddress: string) {
    setState((current) => ({ ...current, error: null }));

    try {
      const response = await fetch("/api/property-insights", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ address: nextAddress }),
      });

      const payload = (await response.json()) as
        | { data: PropertyInsights }
        | { error: string };

      if (!response.ok || "error" in payload) {
        throw new Error("error" in payload ? payload.error : "Lookup failed");
      }

      setState({ error: null, result: payload.data });
    } catch (error) {
      setState({
        error:
          error instanceof Error
            ? error.message
            : "Unable to load property insights.",
        result: null,
      });
    }
  }

  useEffect(() => {
    startTransition(() => {
      void lookupProperty(DEFAULT_ADDRESS);
    });
  }, []);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      await lookupProperty(address);
    });
  }

  const result = state.result;

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(218,165,32,0.22),_transparent_28%),linear-gradient(180deg,_#f5f0e8_0%,_#ece4d4_50%,_#e4dccb_100%)] text-stone-900">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
        <section className="grid gap-6 rounded-[2rem] border border-stone-900/10 bg-white/70 p-6 shadow-[0_24px_80px_rgba(64,42,16,0.12)] backdrop-blur md:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-5">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-stone-600">
              Property mapping workbench
            </p>
            <div className="space-y-3">
              <h1 className="max-w-3xl font-[family-name:var(--font-sora)] text-4xl leading-tight sm:text-5xl">
                Address in, satellite-first property estimate out.
              </h1>
              <p className="max-w-2xl text-base leading-7 text-stone-700">
                This first iteration combines Google Maps APIs, a Leaflet
                analysis view, solar roof data when available, and a fallback
                footprint model to estimate lot, lawn, roof, driveway, and
                elevation.
              </p>
            </div>
            <form className="space-y-3" onSubmit={handleSubmit}>
              <label className="block text-sm font-medium text-stone-700" htmlFor="address">
                Property address
              </label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  id="address"
                  className="h-14 flex-1 rounded-2xl border border-stone-900/10 bg-stone-50 px-4 text-base outline-none transition focus:border-amber-700 focus:bg-white"
                  placeholder="Enter a street address"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                />
                <button
                  className={clsx(
                    "h-14 rounded-2xl px-6 text-sm font-semibold uppercase tracking-[0.18em] transition",
                    isPending
                      ? "cursor-wait bg-stone-400 text-white"
                      : "bg-stone-900 text-stone-50 hover:bg-stone-800",
                  )}
                  disabled={isPending}
                  type="submit"
                >
                  {isPending ? "Analyzing..." : "Inspect property"}
                </button>
              </div>
            </form>
            <div className="flex flex-wrap gap-3 text-sm text-stone-700">
              <span className="rounded-full border border-stone-900/10 bg-stone-50 px-3 py-1.5">
                Google geocoding + elevation
              </span>
              <span className="rounded-full border border-stone-900/10 bg-stone-50 px-3 py-1.5">
                Google satellite imagery
              </span>
              <span className="rounded-full border border-stone-900/10 bg-stone-50 px-3 py-1.5">
                OSM footprint fallback
              </span>
              <span className="rounded-full border border-stone-900/10 bg-stone-50 px-3 py-1.5">
                CV hook ready for refinement
              </span>
            </div>
          </div>
          <div className="grid gap-3 rounded-[1.5rem] bg-stone-900 p-5 text-stone-100">
            <div>
              <p className="text-xs uppercase tracking-[0.26em] text-stone-400">
                Current model
              </p>
              <p className="mt-2 text-xl font-semibold">
                {result?.formattedAddress ?? "Waiting for an address"}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <MetricCard
                label="Lot size"
                value={result ? formatArea(result.metrics.lotSqM) : "--"}
              />
              <MetricCard
                label="Lawn size"
                value={result ? formatArea(result.metrics.lawnSqM) : "--"}
              />
              <MetricCard
                label="Roof size"
                value={result ? formatArea(result.metrics.roofSqM) : "--"}
              />
              <MetricCard
                label="Driveway size"
                value={result ? formatArea(result.metrics.drivewaySqM) : "--"}
              />
            </div>
            <MetricCard
              label="Elevation"
              value={result ? `${metricFormatter.format(result.metrics.elevationM)} m` : "--"}
            />
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-stone-300">
              {result ? (
                <>
                  <p>
                    Boundary source:{" "}
                    <span className="font-semibold text-stone-100">
                      {result.boundarySourceLabel}
                    </span>
                  </p>
                  <p className="mt-2">{result.summary}</p>
                </>
              ) : (
                <p>
                  Submit an address to fetch the map center, elevation, and a
                  first-pass property polygon.
                </p>
              )}
            </div>
          </div>
        </section>

        {state.error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {state.error}
          </div>
        ) : null}

        <section className="grid gap-6 lg:grid-cols-[1.3fr_0.7fr]">
          <div className="overflow-hidden rounded-[2rem] border border-stone-900/10 bg-white/80 shadow-[0_20px_60px_rgba(64,42,16,0.12)] backdrop-blur">
            <div className="border-b border-stone-900/10 px-5 py-4">
              <h2 className="font-[family-name:var(--font-sora)] text-2xl">
                Google satellite view
              </h2>
              <p className="text-sm text-stone-600">
                Satellite base layer with property and building overlays.
              </p>
            </div>
            <GoogleSatelliteMap result={result} />
          </div>
          <div className="grid gap-6">
            <div className="overflow-hidden rounded-[2rem] border border-stone-900/10 bg-white/80 shadow-[0_20px_60px_rgba(64,42,16,0.12)] backdrop-blur">
              <div className="border-b border-stone-900/10 px-5 py-4">
                <h2 className="font-[family-name:var(--font-sora)] text-2xl">
                  Leaflet analysis view
                </h2>
                <p className="text-sm text-stone-600">
                  Neutral preview for debugging polygon geometry.
                </p>
              </div>
              <LeafletPreview result={result} />
            </div>
            <div className="rounded-[2rem] border border-stone-900/10 bg-stone-950 p-5 text-stone-100 shadow-[0_20px_60px_rgba(64,42,16,0.16)]">
              <h2 className="font-[family-name:var(--font-sora)] text-2xl">
                Notes
              </h2>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-stone-300">
                <li>
                  Roof size prefers Google Solar API data and falls back to the
                  building footprint area.
                </li>
                <li>
                  Lot, lawn, and driveway values are heuristic until parcel or
                  CV segmentation data is added.
                </li>
                <li>
                  Aerial segmentation candidates from Hugging Face are listed in
                  the README for the next iteration.
                </li>
              </ul>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
      <p className="text-xs uppercase tracking-[0.24em] text-stone-400">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-stone-50">{value}</p>
    </div>
  );
}
