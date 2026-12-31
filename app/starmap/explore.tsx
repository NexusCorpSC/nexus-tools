"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatDistance } from "@/lib/planet-map-geometry";
import {
  BIOMES,
  BIOME_BODIES,
  BIOME_COLOR,
  biomeAt,
  loadSurface,
  type Biome,
} from "@/lib/star-map-biomes";
import {
  bodyOf,
  geoOfNormal,
  type LaidOutPlace,
  type NearbyPlace,
  type StarMapSurface,
} from "@/lib/star-map-layout";
import { PlaceMarker } from "./place-marker";

const HEADING =
  "mb-1.5 flex items-baseline justify-between text-[11px] font-semibold tracking-[0.1em] text-nexus-muted uppercase";

/**
 * Le climat de chaque lieu au sol d'un corps, lu sur sa carte de surface.
 * `null` tant qu'elle n'est pas lue, ou pour un corps qui n'en a pas.
 */
export function useBiomes(
  places: Map<string, LaidOutPlace>,
  body: string | undefined,
  surfaces: Record<string, StarMapSurface>,
): Map<string, Biome> | null {
  const url =
    body && BIOME_BODIES.has(body) ? surfaces[body]?.texture : undefined;
  const [read, setRead] = useState<{
    url: string;
    biomes: Map<string, Biome>;
  } | null>(null);

  useEffect(() => {
    if (!url || !body) return;
    const abort = new AbortController();
    loadSurface(url, abort.signal)
      .then((surface) => {
        const biomes = new Map<string, Biome>();
        for (const place of places.values()) {
          if (!place.normal || place.type === "region") continue;
          if (bodyOf(places, place)?.slug !== body) continue;
          biomes.set(place.slug, biomeAt(surface, geoOfNormal(place.normal)));
        }
        if (!abort.signal.aborted) setRead({ url, biomes });
      })
      .catch((error) => {
        // Sans la carte, pas de climats : le reste de la Star Map marche.
        if (!abort.signal.aborted)
          console.error("cannot read the surface map", error);
      });
    return () => abort.abort();
  }, [url, body, places]);

  return read && read.url === url ? read.biomes : null;
}

/** Les climats du lieu regardé, à mettre en avant d'un clic. */
export function BiomeSection({
  counts,
  selected,
  onSelect,
}: {
  /** Les avant-postes de chaque climat, sous le lieu regardé. */
  counts: Record<Biome, number>;
  selected: Biome | null;
  onSelect: (biome: Biome | null) => void;
}) {
  const t = useTranslations("StarMap.biomes");
  const total = BIOMES.reduce((sum, biome) => sum + counts[biome], 0);
  if (total === 0) return null;
  return (
    <section className="px-4 pt-3">
      <h3 className={HEADING}>{t("title")}</h3>
      <div
        aria-hidden
        className="mb-2 flex h-1.5 gap-px overflow-hidden rounded"
      >
        {BIOMES.map((biome) => (
          <span
            key={biome}
            style={{
              width: `${(counts[biome] / total) * 100}%`,
              background: BIOME_COLOR[biome],
              opacity: selected && selected !== biome ? 0.25 : 1,
            }}
          />
        ))}
      </div>
      <div
        className="flex flex-wrap gap-1"
        role="group"
        aria-label={t("title")}
      >
        {BIOMES.filter((biome) => counts[biome] > 0 || selected === biome).map(
          (biome) => (
            <button
              key={biome}
              type="button"
              aria-pressed={selected === biome}
              onClick={() => onSelect(selected === biome ? null : biome)}
              className="flex items-center gap-1.5 rounded-full border border-nexus-accent/20 px-2 py-0.5 text-[12px] hover:bg-nexus-accent/10 aria-pressed:border-nexus-accent/70 aria-pressed:bg-nexus-accent/20"
            >
              <i
                aria-hidden
                className="size-2 rounded-full"
                style={{ background: BIOME_COLOR[biome] }}
              />
              {t(biome)}
              <span className="font-mono text-[11px] text-nexus-muted tabular-nums">
                {counts[biome]}
              </span>
            </button>
          ),
        )}
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-nexus-tint-64">
        {t("hint")}
      </p>
    </section>
  );
}

/** Les lieux et marqueurs les plus proches au sol, avec la distance et le cap. */
export function NearbySection({
  title,
  nearby,
  onSelect,
  onPreview,
}: {
  title: string;
  nearby: NearbyPlace[];
  onSelect: (slug: string) => void;
  onPreview: (slug: string | null) => void;
}) {
  const t = useTranslations("StarMap");
  const locale = useLocale();
  if (nearby.length === 0) return null;
  return (
    <section className="px-4 pt-3">
      <h3 className={HEADING}>{title}</h3>
      <div className="grid gap-px">
        {nearby.map(({ place, distance, heading }) => (
          <button
            key={place.slug}
            type="button"
            onClick={() => onSelect(place.slug)}
            onPointerEnter={() => onPreview(place.slug)}
            onPointerLeave={() => onPreview(null)}
            onFocus={() => onPreview(place.slug)}
            onBlur={() => onPreview(null)}
            className="-mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] hover:bg-nexus-accent/10"
          >
            <PlaceMarker place={place} />
            <span className="min-w-0 flex-1 truncate">{place.name}</span>
            <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11.5px] text-nexus-muted tabular-nums">
              {formatDistance(distance, locale)}
              <svg
                viewBox="0 0 10 10"
                className="size-2.5"
                role="img"
                aria-label={t("heading", {
                  heading: Math.round(heading) % 360,
                })}
                // Arrondi : serveur et navigateur n'ont pas les mêmes décimales.
                style={{ transform: `rotate(${Math.round(heading)}deg)` }}
              >
                <path d="M5 0 9 10 5 7.6 1 10Z" fill="currentColor" />
              </svg>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Combien d'avant-postes de chaque climat, sous `root` (ou tout le corps). */
export function useBiomeCounts(
  places: Map<string, LaidOutPlace>,
  biomes: Map<string, Biome> | null,
  root: LaidOutPlace | undefined,
): Record<Biome, number> {
  return useMemo(() => {
    const counts = Object.fromEntries(
      BIOMES.map((biome) => [biome, 0]),
    ) as Record<Biome, number>;
    if (!biomes || !root) return counts;
    const walk = (place: LaidOutPlace, depth: number) => {
      const biome = biomes.get(place.slug);
      if (biome && !place.marker) counts[biome]++;
      if (depth < 12)
        for (const slug of place.children) {
          const child = places.get(slug);
          if (child) walk(child, depth + 1);
        }
    };
    walk(root, 0);
    return counts;
  }, [places, biomes, root]);
}
