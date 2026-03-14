"use client";

import dynamic from "next/dynamic";
import type { PropertyInsights } from "@/lib/types";

const LeafletPreviewInner = dynamic(
  () => import("@/components/leaflet-preview-inner"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[320px] items-center justify-center bg-stone-100 text-sm text-stone-600">
        Loading map…
      </div>
    ),
  },
);

export function LeafletPreview({ result }: { result: PropertyInsights | null }) {
  return <LeafletPreviewInner result={result} />;
}
