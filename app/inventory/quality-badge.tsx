"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// ─── QualityBadge ─────────────────────────────────────────────────────────────

/** Out of 1000: gold from 700, blue from 500, grey below. */
function qualityTier(quality: number) {
  if (quality >= 700) {
    return { pill: "bg-amber-400/12 text-amber-300", bar: "bg-amber-300" };
  }
  if (quality >= 500) {
    return { pill: "bg-[#9ED0FF]/12 text-[#9ED0FF]", bar: "bg-[#9ED0FF]" };
  }
  return { pill: "bg-[#7E9FB7]/15 text-[#A9BFD0]", bar: "bg-[#A9BFD0]" };
}

export function QualityBadge({ quality }: { quality: number }) {
  const t = useTranslations("Inventory");
  const tier = qualityTier(quality);

  return (
    <span
      className="flex items-center gap-2"
      title={t("qualityTitle", { quality })}
    >
      <span
        className={cn(
          "rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums",
          tier.pill,
        )}
      >
        Q {quality}
      </span>
      <span
        aria-hidden
        className="h-1 w-12 overflow-hidden rounded-full bg-[#9ED0FF]/12"
      >
        <span
          className={cn("block h-full rounded-full", tier.bar)}
          style={{ width: `${Math.min(100, Math.max(0, quality / 10))}%` }}
        />
      </span>
    </span>
  );
}
