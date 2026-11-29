import { unstable_cache } from "next/cache";
import {
  browseLore,
  getLoreArticle,
  getStarSystem,
  listLoreCategories,
  listStarSystems,
  type LoreBrowse,
} from "@/lib/lore";

/**
 * Les lectures du lore pour les pages publiques, gardées en cache.
 *
 * Le lore ne change qu'à l'import (`npm run import:game-data`), quelques fois
 * par an, alors que ses pages sont les plus parcourues du site, surtout par
 * les robots : chaque passage relisait la base pour rendre la même chose.
 * Une heure de cache, par page de liste, par article et par système.
 *
 * Les recherches libres ne passent pas par ici : leurs combinaisons sont sans
 * fin et rempliraient le cache pour rien.
 */
const ONE_HOUR = 3600;
const options = { revalidate: ONE_HOUR, tags: ["lore"] };

const browseCached = unstable_cache(
  (category: string | null, page: number) =>
    browseLore({ category: category ?? undefined, page }),
  ["lore-browse"],
  options,
);

/**
 * La liste du lore ; en cache tant qu'il n'y a pas de recherche. Une
 * catégorie inconnue n'y entre pas non plus : l'URL en accepte n'importe
 * laquelle, et chacune ferait une entrée de cache.
 */
export async function browseLorePage(input: LoreBrowse) {
  if (input.query) return browseLore(input);
  if (input.category) {
    const known = await listLoreCategoriesCached();
    if (!known.some((entry) => entry.name === input.category)) {
      return browseLore(input);
    }
  }
  return browseCached(input.category ?? null, input.page ?? 1);
}

export const listLoreCategoriesCached = unstable_cache(
  listLoreCategories,
  ["lore-categories"],
  options,
);

export const listStarSystemsCached = unstable_cache(
  listStarSystems,
  ["lore-systems"],
  options,
);

/** La forme d'un identifiant, d'un slug ou d'un code de système. */
const KEY_PATTERN = /^[\p{L}\p{N} ._'-]{1,120}$/u;

/**
 * Une absence n'entre pas en cache : n'importe quelle adresse y laisserait
 * une entrée, et un article importé après coup resterait introuvable une
 * heure. La lecture lève donc `MISSING`, que le cache ne retient pas.
 */
const MISSING = new Error("LORE_MISSING");

function found<Args extends unknown[], T>(
  read: (...args: Args) => Promise<T | null>,
) {
  return async (...args: Args): Promise<T> => {
    const value = await read(...args);
    if (value === null) throw MISSING;
    return value;
  };
}

async function orNull<T>(reading: Promise<T>): Promise<T | null> {
  try {
    return await reading;
  } catch (error) {
    if (error === MISSING) return null;
    throw error;
  }
}

const articleCached = unstable_cache(
  found(getLoreArticle),
  ["lore-article"],
  options,
);
const systemCached = unstable_cache(
  found(getStarSystem),
  ["lore-system"],
  options,
);

/** Un article ; une clé qui n'a pas la forme attendue n'entre pas en cache. */
export function getLoreArticleCached(idOrSlug: string) {
  return KEY_PATTERN.test(idOrSlug)
    ? orNull(articleCached(idOrSlug))
    : getLoreArticle(idOrSlug);
}

export function getStarSystemCached(codeOrName: string) {
  return KEY_PATTERN.test(codeOrName)
    ? orNull(systemCached(codeOrName))
    : getStarSystem(codeOrName);
}
