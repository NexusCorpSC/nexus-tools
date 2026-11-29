import { unstable_cache } from "next/cache";
import db from "@/lib/db";

/**
 * Les fiches publiques du site, pour `app/sitemap.ts` : leur adresse et, quand
 * la base la connaît, leur dernière modification. Une lecture par collection,
 * gardée un jour en cache : les robots relisent le sitemap bien plus souvent
 * que les fiches ne changent, et la liste n'a pas à coûter une requête à
 * chaque passage.
 */
export type SitemapEntry = { path: string; lastModified?: string };

const ONE_DAY = 86_400;
/** Largement au-dessus du catalogue d'aujourd'hui, et borne une base emballée. */
const MAX_PER_KIND = 10_000;

const LIVE = { removedAt: { $exists: false } } as const;
const IN_GAME = { removedInVersion: { $exists: false } } as const;

function iso(value: unknown): string | undefined {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
    return value;
  }
  return undefined;
}

async function list(
  collection: string,
  filter: Record<string, unknown>,
  key: string,
  path: (key: string) => string,
): Promise<SitemapEntry[]> {
  const docs = await db
    .db()
    .collection(collection)
    .find(filter, { projection: { [key]: 1, updatedAt: 1 } })
    .limit(MAX_PER_KIND)
    .toArray();
  const entries: SitemapEntry[] = [];
  for (const doc of docs) {
    const value = doc[key];
    const id =
      typeof value === "string" ? value : value ? String(value) : undefined;
    if (!id) continue;
    const lastModified = iso(doc.updatedAt);
    entries.push({ path: path(id), ...(lastModified && { lastModified }) });
  }
  return entries;
}

const READERS: Record<string, () => Promise<SitemapEntry[]>> = {
  lore: () => list("loreArticles", LIVE, "wikiId", (id) => `/lore/${id}`),
  systems: () =>
    list(
      "starmap",
      { kind: "system", ...LIVE },
      "code",
      (code) => `/lore/systemes/${encodeURIComponent(code)}`,
    ),
  places: () =>
    list(
      "gameLocations",
      { privacy: { $exists: false } },
      "slug",
      (slug) => `/lieux/${slug}`,
    ),
  items: () => list("gameItems", {}, "slug", (slug) => `/items/${slug}`),
  blueprints: () =>
    list(
      "blueprints",
      IN_GAME,
      "slug",
      (slug) => `/crafting/blueprints/${slug}`,
    ),
  missions: () =>
    list(
      "missions",
      { ...IN_GAME, replacedBy: { $exists: false } },
      "_id",
      (id) => `/missions/${id}`,
    ),
  factions: () =>
    list("factions", IN_GAME, "_id", (id) => `/missions/factions/${id}`),
  timeline: () =>
    list("timelineEvents", LIVE, "slug", (slug) => `/timeline/${slug}`),
};

/**
 * Toutes les fiches publiques. Une collection qui ne répond pas ne fait pas
 * tomber le sitemap : les autres sont servies, et la panne est journalisée.
 */
export async function listSitemapEntries(): Promise<SitemapEntry[]> {
  const groups = await Promise.all(
    Object.entries(READERS).map(async ([kind, read]) => {
      try {
        return await unstable_cache(read, ["sitemap", kind], {
          revalidate: ONE_DAY,
        })();
      } catch (error) {
        console.error(`sitemap: ${kind}`, error);
        return [];
      }
    }),
  );
  return groups.flat();
}
