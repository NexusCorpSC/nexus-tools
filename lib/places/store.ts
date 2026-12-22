/** La collection des lieux et les petits outils que tous partagent. */
import "server-only";
import db from "@/lib/db";
import { MAX_PLACE_TEXT_LENGTH, type Place } from "@/types/places";

const COLLECTION = "gameLocations";

export type PlaceDbModel = Place;

/**
 * `locations` appartient à l'inventaire — ce sont les endroits qu'un joueur
 * nomme pour ranger ses caisses. Le catalogue vit à côté, dans `gameLocations`,
 * et l'unicité du slug est tenue par l'index de `scripts/ensure-indexes.ts`
 * plutôt que par une lecture suivie d'une écriture, que deux créations
 * simultanées passeraient toutes les deux.
 */
export function collection() {
  return db.db().collection<PlaceDbModel>(COLLECTION);
}

/**
 * Les lieux du catalogue, sans les lieux privés (`privacy`, voir
 * `lib/private-places.ts`), qui vivent dans la même collection. Toute lecture
 * publique le porte : un lieu privé ne se montre qu'à qui le voit, et ne
 * compte ni dans les enfants ni dans les magasins de son parent.
 */
export const PUBLIC_PLACES = { privacy: { $exists: false } } as const;

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: number }).code === 11000
  );
}

/**
 * Escapes regex metacharacters: these filters are publicly reachable, so an
 * unescaped `$regex` would let a caller change the matching semantics or send
 * a pathological pattern.
 */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function text(
  value: unknown,
  maxLength = MAX_PLACE_TEXT_LENGTH,
): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function optionalText(
  value: unknown,
  maxLength = MAX_PLACE_TEXT_LENGTH,
): string | undefined {
  return text(value, maxLength) || undefined;
}

/**
 * L'image d'un lieu ou d'un plan est toujours téléversée, jamais saisie : une
 * URL hors des hôtes listés dans `next.config.ts` ferait lever `next/image` au
 * rendu, et un `javascript:` s'exécuterait à chaque visite.
 */
export function optionalUrl(value: unknown): string | undefined {
  const url = optionalText(value, 2048);
  if (!url) return undefined;
  return /^https?:\/\//i.test(url) ? url : undefined;
}

export function withoutUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((entry) => withoutUndefined(entry)) as T;
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [key, withoutUndefined(entry)]),
    ) as T;
  }
  return value;
}

// ─── Lecture ─────────────────────────────────────────────────────────────────

export const SUMMARY_PROJECTION = {
  _id: 0,
  id: 1,
  slug: 1,
  name: 1,
  type: 1,
  imageUrl: 1,
  services: 1,
  shopCategory: 1,
  parentSlug: 1,
  parentName: 1,
  depth: 1,
  systemSlug: 1,
  systemName: 1,
  bodySlug: 1,
  bodyName: 1,
  childCount: 1,
  shopCount: 1,
  planCount: 1,
} as const;
