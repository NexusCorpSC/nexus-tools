/**
 * L'API du Star Citizen Wiki (api.star-citizen.wiki) comme source des
 * blueprints, des factions et des missions. C'est la source par défaut.
 *
 * L'API est documentée (`/api/openapi`) et versionnée par version du jeu
 * (`?version=4.10.1-LIVE.12660092`). Pour limiter les requêtes, tout passe
 * par les listes, à 200 lignes par page (le maximum) :
 *   - `/api/blueprints`, environ 9 pages ;
 *   - `/api/missions`, les missions regroupées comme en jeu, environ 9 pages ;
 *   - `/api/missions?filter[grouped]=false`, chaque variante, environ 26
 *     pages : elles seules donnent les noms techniques de toutes les variantes,
 *     qui retrouvent les missions déjà en base ;
 *   - `/api/factions`, une page.
 * Une cinquantaine de requêtes pour tout le catalogue, au lieu d'une par fiche.
 *
 * Les réputations demandent le détail de chaque faction qui en a une
 * (`/api/factions/<uuid>`, une quarantaine) : la liste ne donne pas le barème.
 * Elles relisent aussi la liste des missions, pour les pistes qu'une faction
 * fait monter en dehors de son barème (Security chez Eckhart).
 *
 * Ce que les listes n'ont pas :
 *   - la recette complète d'un blueprint (emplacements, qualité minimale)
 *     n'est qu'au détail. La liste donne les ingrédients, assez pour savoir
 *     si la recette en base est toujours la bonne (`fingerprint`) : le
 *     détail n'est demandé que pour les blueprints nouveaux ou modifiés ;
 *   - le montant de la récompense manque pour beaucoup de missions : une
 *     mission déjà en base garde alors le sien ;
 *   - le type de mission du jeu (Mercenary, Delivery…) n'est qu'au détail :
 *     la liste n'a que la famille de la mission (Security, Hauling…), qui
 *     sert de type ;
 *   - la sous-catégorie des blueprints : une fiche garde la sienne.
 */

import type {
  BlueprintCraftedStat,
  BlueprintQualityModifier,
  BlueprintRecipe,
} from "@/types/crafting";
import {
  cleanGameText,
  fetchJson as fetchSourceJson,
  ingredientsFingerprint,
  isNumber,
  isObject,
  isString,
  isStringOrNull,
  keepValid as keepValidFrom,
  SourceFormatError,
  type GameBlueprint,
  type GameData,
  type GameMission,
  type GameReputationFaction,
  type GameReputationTrack,
} from "./source";

const WIKI_API = "https://api.star-citizen.wiki/api";
const PAGE_SIZE = 200;
/** Des pages lues en parallèle, sans charger un service tenu par des bénévoles. */
const CONCURRENCY = 4;

// ─── Forme brute des réponses ─────────────────────────────────────────────────

type RawIngredient = {
  name: string;
  kind: string;
  quantity_scu: number | null;
  quantity: number | null;
};

type RawBlueprint = {
  uuid: string;
  key: string;
  output_item_uuid: string | null;
  output_name: string | null;
  craft_time_seconds: number;
  ingredients: RawIngredient[];
  output: { type: string | null } | null;
};

type RawMission = {
  uuid: string;
  title: string;
  description: string | null;
  debug_name: string | null;
  mission_giver: string | null;
  faction: { uuid: string; name: string } | null;
  illegal: boolean | null;
  shareable: boolean | null;
  reward_min: number | null;
  reward_max: number | null;
  reward_scope: string | null;
  released: boolean;
  not_for_release: boolean | null;
  variants?: { uuid: string }[] | null;
  blueprints?: { link: string }[] | null;
};

type RawFaction = { uuid: string; name: string };

type RawStanding = {
  name: string;
  /** `null` pour les barèmes dont les rangs n'ont pas de nom affiché. */
  display_name: string | null;
  min_reputation: number;
};

type RawFactionDetail = RawFaction & {
  description?: string | null;
  lawful?: boolean | null;
  focus?: string | null;
  headquarters?: string | null;
  default_reaction?: string | null;
  reputation_ladder?: {
    scope_name: string;
    display_name: string;
    initial_reputation?: number | null;
    standings: RawStanding[];
  } | null;
};

type RawRequirement = {
  kind: string;
  name?: string;
  quantity_scu?: number | null;
  quantity?: number | null;
  min_quality?: number | null;
  children?: RawRequirement[];
};

// ─── Vérification de forme ────────────────────────────────────────────────────

function blueprintProblem(raw: unknown): string | null {
  if (!isObject(raw)) return "pas un objet";
  if (!isString(raw.uuid)) return "uuid";
  if (!isString(raw.key)) return "key";
  if (!isStringOrNull(raw.output_name ?? null)) return "output_name";
  if (!isStringOrNull(raw.output_item_uuid ?? null)) return "output_item_uuid";
  if (!isNumber(raw.craft_time_seconds)) return "craft_time_seconds";
  if (raw.output != null && !isObject(raw.output)) return "output";
  if (!Array.isArray(raw.ingredients)) return "ingredients";
  for (const ingredient of raw.ingredients) {
    if (!isObject(ingredient) || !isString(ingredient.name))
      return "ingredients[].name";
    if (!isNumber(ingredient.quantity_scu) && !isNumber(ingredient.quantity))
      return "ingredients[].quantity";
  }
  return null;
}

function missionProblem(raw: unknown): string | null {
  if (!isObject(raw)) return "pas un objet";
  if (!isString(raw.uuid)) return "uuid";
  if (!isString(raw.title)) return "title";
  if (!isStringOrNull(raw.debug_name ?? null)) return "debug_name";
  if (!isStringOrNull(raw.description ?? null)) return "description";
  if (!isStringOrNull(raw.mission_giver ?? null)) return "mission_giver";
  if (!isStringOrNull(raw.reward_scope ?? null)) return "reward_scope";
  if (
    raw.faction != null &&
    (!isObject(raw.faction) ||
      !isString(raw.faction.uuid) ||
      !isString(raw.faction.name))
  )
    return "faction";
  if (typeof raw.released !== "boolean") return "released";
  if (raw.reward_min != null && !isNumber(raw.reward_min)) return "reward_min";
  if (raw.reward_max != null && !isNumber(raw.reward_max)) return "reward_max";
  if (
    raw.variants != null &&
    (!Array.isArray(raw.variants) ||
      !raw.variants.every(
        (variant) => isObject(variant) && isString(variant.uuid),
      ))
  )
    return "variants";
  if (
    raw.blueprints != null &&
    (!Array.isArray(raw.blueprints) ||
      !raw.blueprints.every(
        (reward) => isObject(reward) && isString(reward.link),
      ))
  )
    return "blueprints";
  return null;
}

function factionProblem(raw: unknown): string | null {
  if (!isObject(raw)) return "pas un objet";
  if (!isString(raw.uuid)) return "uuid";
  if (!isString(raw.name)) return "name";
  return null;
}

function factionDetailProblem(raw: unknown): string | null {
  const base = factionProblem(raw);
  if (base) return base;
  const faction = raw as Record<string, unknown>;
  for (const key of [
    "description",
    "focus",
    "headquarters",
    "default_reaction",
  ])
    if (!isStringOrNull(faction[key] ?? null)) return key;
  const ladder = faction.reputation_ladder;
  if (ladder == null) return null;
  if (!isObject(ladder)) return "reputation_ladder";
  if (!isString(ladder.scope_name)) return "reputation_ladder.scope_name";
  if (!isString(ladder.display_name)) return "reputation_ladder.display_name";
  if (ladder.initial_reputation != null && !isNumber(ladder.initial_reputation))
    return "reputation_ladder.initial_reputation";
  if (!Array.isArray(ladder.standings)) return "reputation_ladder.standings";
  for (const standing of ladder.standings) {
    if (
      !isObject(standing) ||
      !isString(standing.name) ||
      !isStringOrNull(standing.display_name ?? null) ||
      !isNumber(standing.min_reputation)
    )
      return "reputation_ladder.standings[]";
  }
  return null;
}

function keepValid<T>(
  label: string,
  rows: unknown[],
  problem: (raw: unknown) => string | null,
  warnings: string[],
): T[] {
  return keepValidFrom<T>("l'API du wiki", label, rows, problem, warnings);
}

// ─── Conversion ───────────────────────────────────────────────────────────────

/**
 * La catégorie des fiches, dans le vocabulaire des premiers imports (celui de
 * scmdb) que les filtres du site connaissent. Un type inconnu passe tel quel,
 * en minuscules, et le rapport le signale.
 */
const CATEGORIES: [RegExp, string][] = [
  [/^Weapon(Gun|Personal)$/, "weapons"],
  [/^WeaponAttachment$/, "ammo"],
  [/^WeaponMining$/, "mininglaser"],
  [/^Char_(Armor|Clothing)_/, "armour"],
  [/^Container$/, "orepod"],
  [/^(Misc|Cargo)$/, "missionitems"],
  [/^Cooler$/, "cooler"],
  [/^(TractorBeam|SalvageHead)$/, "tractorbeam"],
  [/^MiningModifier$/, "miningmodule"],
  [/^SalvageModifier$/, "salvage"],
  [/^DockingCollar$/, "refuelling"],
  [/^PowerPlant$/, "powerplant"],
  [/^QuantumDrive$/, "quantumdrive"],
  [/^Radar$/, "radar"],
  [/^Shield$/, "shield"],
];

function toCategory(type: string | null, unknown: Set<string>): string {
  if (!type) return "other";
  const found = CATEGORIES.find(([pattern]) => pattern.test(type));
  if (found) return found[1];
  unknown.add(type);
  return type.toLowerCase();
}

function toBlueprint(
  raw: RawBlueprint,
  unknownTypes: Set<string>,
): GameBlueprint {
  return {
    gameId: raw.uuid,
    tag: raw.key,
    name: raw.output_name?.trim() || null,
    category: toCategory(raw.output?.type ?? null, unknownTypes),
    productEntityClass: raw.output_item_uuid ?? undefined,
    craftingTime: raw.craft_time_seconds,
    fingerprint: ingredientsFingerprint(
      raw.craft_time_seconds,
      raw.ingredients.map((ingredient) => ({
        name: ingredient.name,
        quantity: (ingredient.quantity_scu ?? ingredient.quantity)!,
      })),
    ),
  };
}

/** Le GUID du blueprint au bout du lien `…/api/blueprints/<guid>`. */
const BLUEPRINT_LINK = /\/blueprints\/([0-9a-f-]{36})(?:$|[?#/])/i;

function toMission(
  raw: RawMission,
  variantNames: Map<string, string>,
  unreadLinks: Set<string>,
): GameMission {
  const variants = (raw.variants ?? []).map((variant) => variant.uuid);
  const debugNames = new Set(raw.debug_name ? [raw.debug_name] : []);
  for (const uuid of variants) {
    const name = variantNames.get(uuid);
    if (name) debugNames.add(name);
  }

  const blueprintGameIds = new Set<string>();
  for (const reward of raw.blueprints ?? []) {
    const gameId = reward.link.match(BLUEPRINT_LINK)?.[1];
    if (gameId) blueprintGameIds.add(gameId.toLowerCase());
    else unreadLinks.add(reward.link);
  }

  // `reward_max` vaut 0 quand la récompense est fixe ; les deux à 0 veulent
  // dire que le wiki n'a pas le montant, pas que la mission ne paie rien.
  const reward = Math.max(raw.reward_min ?? 0, raw.reward_max ?? 0);

  return {
    id: raw.uuid,
    gameIds: [...new Set([raw.uuid, ...variants])],
    debugNames: [...debugNames],
    // La catégorie du jeu (career, story, event) n'est pas au wiki.
    category: undefined,
    // Le type du jeu n'est qu'au détail ; la liste a la famille de la mission
    // (Security, Hauling…), qui en tient lieu.
    missionType: raw.reward_scope ?? "",
    title: cleanGameText(raw.title),
    description: cleanGameText(raw.description ?? ""),
    factionGameId: raw.faction?.uuid ?? null,
    factionName:
      (raw.faction?.name ?? raw.mission_giver ?? "").trim() || undefined,
    canBeShared: raw.shareable ?? false,
    illegal: raw.illegal ?? false,
    rewardUEC: reward > 0 ? reward : undefined,
    blueprintGameIds: [...blueprintGameIds],
  };
}

function toReputationFaction(raw: RawFactionDetail): GameReputationFaction {
  const text = (value: string | null | undefined) =>
    value?.trim() ? cleanGameText(value) : undefined;
  const ladder = raw.reputation_ladder;
  return {
    gameId: raw.uuid,
    name: raw.name.trim(),
    description: text(raw.description),
    lawful: raw.lawful ?? undefined,
    focus: text(raw.focus),
    headquarters: text(raw.headquarters),
    defaultReaction: text(raw.default_reaction),
    ladder: ladder
      ? {
          scope: ladder.scope_name,
          name: ladder.display_name.trim(),
          initialReputation: ladder.initial_reputation ?? 0,
          levels: ladder.standings.map((standing) => ({
            gameName: standing.name,
            name: standing.display_name?.trim() ?? "",
            minReputation: standing.min_reputation,
          })),
        }
      : null,
  };
}

// ─── Téléchargement ───────────────────────────────────────────────────────────

function fetchJson(url: string): Promise<unknown> {
  return fetchSourceJson(url, "l'API du wiki a peut-être changé d'adresse.");
}

/** Lance `tasks` avec au plus `limit` en cours à la fois, dans l'ordre. */
export async function pool<T>(
  tasks: (() => Promise<T>)[],
  limit = CONCURRENCY,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await tasks[index]();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, worker),
  );
  return results;
}

export type WikiStats = { requests: number };

function url(endpoint: string, params: Record<string, string>): string {
  return `${WIKI_API}/${endpoint}?${new URLSearchParams(params)}`;
}

type Page = { data: unknown[]; lastPage: number };

function readPage(raw: unknown, address: string): Page {
  if (
    !isObject(raw) ||
    !Array.isArray(raw.data) ||
    !isObject(raw.meta) ||
    !isNumber(raw.meta.last_page)
  ) {
    throw new SourceFormatError(
      `${address} : réponse sans \`data\` ou sans \`meta.last_page\`. Le format de l'API du wiki a probablement changé ; rien n'a été écrit.`,
    );
  }
  return { data: raw.data, lastPage: raw.meta.last_page };
}

/** Le détail d'une fiche (`missions/<uuid>`…), tel que l'API le renvoie. */
export async function detail(
  endpoint: string,
  params: Record<string, string>,
  stats: WikiStats,
): Promise<unknown> {
  stats.requests += 1;
  return fetchJson(url(endpoint, params));
}

/** Toutes les lignes d'une liste : la première page dit combien il y en a. */
export async function list(
  endpoint: string,
  params: Record<string, string>,
  stats: WikiStats,
): Promise<unknown[]> {
  const pageUrl = (page: number) =>
    url(endpoint, {
      ...params,
      "page[size]": String(PAGE_SIZE),
      "page[number]": String(page),
    });
  stats.requests += 1;
  const first = readPage(await fetchJson(pageUrl(1)), pageUrl(1));
  const rest = await pool(
    Array.from({ length: first.lastPage - 1 }, (_, i) => async () => {
      stats.requests += 1;
      return readPage(await fetchJson(pageUrl(i + 2)), pageUrl(i + 2)).data;
    }),
  );
  return [...first.data, ...rest.flat()];
}

/**
 * La version à importer : celle demandée (sans tenir compte de la casse :
 * scmdb écrit `live`, le wiki `LIVE`), sinon celle que le wiki sert par
 * défaut, le dernier LIVE qu'il a extrait.
 */
export async function resolveWikiVersion(
  requested: string | undefined,
  stats: WikiStats,
): Promise<string> {
  const versions = (await list("game-versions", {}, stats)).filter(
    (entry): entry is { code: string; is_default?: boolean } =>
      isObject(entry) && isString(entry.code),
  );
  const version = requested
    ? versions.find(
        (entry) => entry.code.toLowerCase() === requested.toLowerCase(),
      )
    : versions.find((entry) => entry.is_default === true);
  if (!version) {
    throw new SourceFormatError(
      requested
        ? `Le wiki ne connaît pas la version ${requested} (${versions.map((entry) => entry.code).join(", ")}).`
        : `Le wiki n'a pas de version par défaut (${WIKI_API}/game-versions).`,
    );
  }
  return version.code;
}

/** Ce qu'il faut lire : les listes de missions coûtent les trois quarts des requêtes. */
export type WikiParts = { blueprints: boolean; missions: boolean };

/** Les blueprints, les factions et les missions d'une version, par les listes. */
export async function loadWiki(
  version: string,
  parts: WikiParts,
  stats: WikiStats,
): Promise<GameData> {
  const params = { version };
  const warnings: string[] = [];
  const data: GameData = {
    source: "wiki",
    version,
    blueprints: [],
    factions: [],
    missions: [],
    warnings,
  };

  // L'une après l'autre : chacune lit déjà ses pages en parallèle.
  if (parts.blueprints) {
    const unknownTypes = new Set<string>();
    data.blueprints = keepValid<RawBlueprint>(
      "Blueprints",
      await list("blueprints", params, stats),
      blueprintProblem,
      warnings,
    ).map((raw) => toBlueprint(raw, unknownTypes));
    if (unknownTypes.size > 0) {
      warnings.push(
        `Types d'objet sans catégorie connue, gardés tels quels : ${[...unknownTypes].join(", ")}`,
      );
    }
  }

  if (parts.missions) {
    const missionRows = await list("missions", params, stats);
    const variantRows = await list(
      "missions",
      { ...params, "filter[grouped]": "false" },
      stats,
    );
    const factionRows = await list("factions", params, stats);

    const variantNames = new Map<string, string>();
    for (const raw of keepValid<RawMission>(
      "Variantes de missions",
      variantRows,
      missionProblem,
      warnings,
    )) {
      if (raw.debug_name) variantNames.set(raw.uuid, raw.debug_name);
    }

    const unreadLinks = new Set<string>();
    data.missions = keepValid<RawMission>(
      "Missions",
      missionRows,
      missionProblem,
      warnings,
    )
      .filter((raw) => raw.released && !raw.not_for_release)
      .map((raw) => toMission(raw, variantNames, unreadLinks));
    if (unreadLinks.size > 0) {
      warnings.push(
        `${unreadLinks.size} lien(s) de blueprint récompensé illisible(s), par ex. ${[...unreadLinks][0]}`,
      );
    }

    data.factions = keepValid<RawFaction>(
      "Factions",
      factionRows,
      factionProblem,
      warnings,
    ).map((raw) => ({ gameId: raw.uuid, name: raw.name.trim() }));
  }

  return data;
}

// ─── Réputations ──────────────────────────────────────────────────────────────

/**
 * Les pistes que le barème d'une faction couvre déjà ou qui ne sont pas des
 * carrières : la réputation générique et l'affinité avec un personnage.
 */
const NOT_A_TRACK = new Set(["FactionReputation", "Affinity"]);

/**
 * Les pistes que les missions font monter, d'après la réputation qu'elles
 * donnent (`reputation_gained`) et les rangs qu'elles demandent. Une ligne
 * d'une autre forme est passée : ces pistes complètent les barèmes, elles ne
 * justifient pas d'arrêter l'import.
 */
function toReputationTracks(rows: unknown[]): GameReputationTrack[] {
  const tracks = new Map<
    string,
    { factionIds: Set<string>; standings: Set<string> }
  >();
  for (const raw of rows) {
    if (!isObject(raw) || raw.released !== true || raw.not_for_release === true)
      continue;
    if (!Array.isArray(raw.reputation_gained)) continue;
    const standings = [raw.min_standing, raw.max_standing]
      .map((standing) => (isObject(standing) ? standing.name : undefined))
      .filter(isString);
    for (const gained of raw.reputation_gained) {
      if (!isObject(gained) || !isString(gained.scope)) continue;
      if (!isString(gained.faction_uuid) || NOT_A_TRACK.has(gained.scope))
        continue;
      let track = tracks.get(gained.scope);
      if (!track)
        tracks.set(
          gained.scope,
          (track = { factionIds: new Set(), standings: new Set() }),
        );
      track.factionIds.add(gained.faction_uuid);
      for (const name of standings) track.standings.add(name.trim());
    }
  }
  return [...tracks]
    .map(([scope, track]) => ({
      scope,
      factionIds: [...track.factionIds].sort(),
      standings: [...track.standings].sort(),
    }))
    .sort((a, b) => a.scope.localeCompare(b.scope));
}

/**
 * Les factions qui suivent la réputation des joueurs, chacune avec son
 * barème (la liste filtrée, puis le détail de chacune), et les autres pistes
 * que leurs missions font monter (la liste des missions).
 */
export async function loadWikiReputations(
  version: string,
  stats: WikiStats,
  warnings: string[],
): Promise<{
  factions: GameReputationFaction[];
  tracks: GameReputationTrack[];
}> {
  const listed = keepValid<RawFaction>(
    "Factions à réputation",
    await list(
      "factions",
      { version, "filter[has_reputation]": "true" },
      stats,
    ),
    factionProblem,
    warnings,
  );
  const details = await pool(
    listed.map((faction) => async () => {
      stats.requests += 1;
      const raw = await fetchJson(url(`factions/${faction.uuid}`, { version }));
      return isObject(raw) ? raw.data : raw;
    }),
  );
  const factions = keepValid<RawFactionDetail>(
    "Barèmes de réputation",
    details,
    factionDetailProblem,
    warnings,
  ).map(toReputationFaction);
  const tracks = toReputationTracks(await list("missions", { version }, stats));
  return { factions, tracks };
}

// ─── Recettes ─────────────────────────────────────────────────────────────────

function leaves(node: RawRequirement): RawRequirement[] {
  if (node.kind === "group" || node.kind === "root")
    return (node.children ?? []).flatMap(leaves);
  return [node];
}

/**
 * Un effet de qualité brut (`tiers[].requirements.children[].modifiers[]`) :
 * une courbe par tronçons (`value_segments`) ou une seule plage
 * (`quality_range` + `modifier_range`). Une plage vide (`[]` ou `null`) dit
 * que la propriété n'est pas touchée : l'effet est ignoré.
 */
function toQualityModifier(
  raw: unknown,
  betterWhen: Map<string, string>,
): BlueprintQualityModifier | null {
  if (!isObject(raw) || !isString(raw.key)) return null;
  const additive = raw.value_range_type === "linear_integer_additive";
  const segments: BlueprintQualityModifier["segments"] = [];
  if (Array.isArray(raw.value_segments) && raw.value_segments.length > 0) {
    for (const segment of raw.value_segments) {
      if (!isObject(segment)) return null;
      const start = additive
        ? segment.additive_at_start
        : segment.modifier_at_start;
      const end = additive ? segment.additive_at_end : segment.modifier_at_end;
      if (
        !isNumber(segment.quality_min) ||
        !isNumber(segment.quality_max) ||
        !isNumber(start) ||
        !isNumber(end)
      )
        return null;
      segments.push({
        from: segment.quality_min,
        to: segment.quality_max,
        start,
        end,
      });
    }
  } else if (
    !additive &&
    isObject(raw.quality_range) &&
    isObject(raw.modifier_range) &&
    isNumber(raw.quality_range.min) &&
    isNumber(raw.quality_range.max) &&
    isNumber(raw.modifier_range.at_min_quality) &&
    isNumber(raw.modifier_range.at_max_quality)
  ) {
    segments.push({
      from: raw.quality_range.min,
      to: raw.quality_range.max,
      start: raw.modifier_range.at_min_quality,
      end: raw.modifier_range.at_max_quality,
    });
  }
  if (segments.length === 0) return null;
  const neutral = additive ? 0 : 1;
  if (segments.every((s) => s.start === neutral && s.end === neutral))
    return null;
  const direction = betterWhen.get(raw.key);
  return {
    key: raw.key,
    label: isString(raw.name) ? raw.name : raw.key,
    betterWhen:
      direction === "higher" || direction === "lower" || direction === "neutral"
        ? direction
        : undefined,
    mode: additive ? "additive" : "multiplier",
    segments,
  };
}

/** Le sens (`better_when`) de chaque propriété, que seul `requirement_groups` donne. */
function betterWhenByKey(data: Record<string, unknown>): Map<string, string> {
  const directions = new Map<string, string>();
  const visit = (node: unknown) => {
    if (!isObject(node)) return;
    if (Array.isArray(node.modifiers))
      for (const modifier of node.modifiers)
        if (
          isObject(modifier) &&
          isString(modifier.property_key) &&
          isString(modifier.better_when)
        )
          directions.set(modifier.property_key, modifier.better_when);
    if (Array.isArray(node.children)) node.children.forEach(visit);
  };
  if (Array.isArray(data.requirement_groups))
    data.requirement_groups.forEach(visit);
  return directions;
}

/** La recette d'un blueprint, depuis son détail : un emplacement par groupe. */
function toRecipe(raw: unknown): BlueprintRecipe | null {
  if (!isObject(raw) || !isObject(raw.data)) return null;
  const { data } = raw;
  const tiers = data.tiers;
  if (!Array.isArray(tiers) || !isObject(tiers[0])) return null;
  const tier = tiers[0];
  const requirements = tier.requirements as RawRequirement | undefined;
  const craftingTime = isNumber(tier.craft_time_seconds)
    ? tier.craft_time_seconds
    : data.craft_time_seconds;
  if (!isObject(requirements) || !Array.isArray(requirements.children))
    return null;
  if (!isNumber(craftingTime)) return null;

  const directions = betterWhenByKey(data);
  const components: BlueprintRecipe["components"] = [];
  for (const group of requirements.children) {
    if (!isObject(group) || !isString(group.name)) return null;
    // Les effets sont portés par le groupe, parfois par un de ses matériaux.
    const modifiers: BlueprintQualityModifier[] = [];
    for (const node of [group, ...leaves(group)]) {
      const raw = (node as { modifiers?: unknown }).modifiers;
      if (!Array.isArray(raw)) continue;
      for (const entry of raw) {
        const modifier = toQualityModifier(entry, directions);
        if (modifier && !modifiers.some((m) => m.key === modifier.key))
          modifiers.push(modifier);
      }
    }
    const options = [];
    for (const leaf of leaves(group)) {
      const quantity = leaf.quantity_scu ?? leaf.quantity;
      if (!isString(leaf.name) || !isNumber(quantity)) return null;
      options.push({
        quantity,
        minQuality: isNumber(leaf.min_quality) ? leaf.min_quality : undefined,
        unit: leaf.kind === "resource" ? "SCU" : "unit",
        name: leaf.name,
      });
    }
    components.push({
      name: group.name,
      options,
      ...(modifiers.length > 0 ? { modifiers } : {}),
    });
  }
  return { craftingTime, components };
}

/** L'objet fabriqué, pour les statistiques de base que la qualité modifie. */
function outputItemId(raw: unknown): string | null {
  if (!isObject(raw) || !isObject(raw.data)) return null;
  return isString(raw.data.output_item_uuid) ? raw.data.output_item_uuid : null;
}

const num = (value: unknown): number | undefined =>
  isNumber(value) ? value : undefined;

/**
 * Les dégâts d'un tir. Le wiki arrondit `damage_per_shot` au dixième (13,8
 * pour 13,75) : quand il n'est que l'arrondi des dégâts de chaque projectile
 * (× projectiles), la valeur exacte est gardée. Une arme à charge garde
 * `damage_per_shot`, le tir chargé.
 */
function weaponDamage(weapon: Record<string, unknown>): number | undefined {
  const rounded = num(weapon.damage_per_shot);
  const parts = Array.isArray(weapon.damages)
    ? weapon.damages
        .map((part) => (isObject(part) ? num(part.damage) : undefined))
        // Le wiki liste parfois des parts de 0,0001 (distorsion…) : du bruit.
        .filter(
          (value): value is number => value !== undefined && value >= 0.01,
        )
    : [];
  if (parts.length === 0) return rounded;
  const pellets = num(weapon.pellets_per_shot) ?? 1;
  const exact = parts.reduce((sum, value) => sum + value, 0) * pellets;
  if (rounded === undefined || rounded === 0) return exact;
  return Math.abs(rounded - exact) < 0.06 ? exact : rounded;
}

/**
 * Les statistiques de base de l'objet fabriqué (`/api/items/<uuid>`) que les
 * propriétés de qualité touchent. Une propriété sans valeur connue (le recul
 * des armes, absent du wiki) n'en a pas : le site n'affiche que son écart.
 */
export function toCraftedStats(
  raw: unknown,
  keys: Set<string>,
): BlueprintCraftedStat[] {
  if (!isObject(raw) || !isObject(raw.data)) return [];
  const item = raw.data;
  const stats: BlueprintCraftedStat[] = [];
  const push = (
    id: string,
    value: number | undefined,
    statKeys: string[],
    unit?: string,
    group?: string,
  ) => {
    const used = statKeys.filter((key) => keys.has(key));
    if (value === undefined || used.length === 0) return;
    // Un laser de minage a 0 dégât par tir : rien à multiplier.
    if (value === 0 && statKeys.includes("weapon_damage")) return;
    stats.push({
      id,
      value,
      keys: used,
      ...(unit ? { unit } : {}),
      ...(group ? { group } : {}),
    });
  };

  const mining = isObject(item.mining_laser) ? item.mining_laser : null;
  const weapon = mining
    ? null
    : isObject(item.personal_weapon)
      ? item.personal_weapon
      : isObject(item.vehicle_weapon)
        ? item.vehicle_weapon
        : null;
  if (mining) {
    // Un laser de minage : « Laser Power » (weapon_damage) est sa puissance.
    const power = isObject(mining.laser_power) ? mining.laser_power : {};
    push("laserPower", num(power.max) ?? num(power.maximum), ["weapon_damage"]);
  }
  if (weapon) {
    const damage = weaponDamage(weapon);
    const modes = (Array.isArray(weapon.modes) ? weapon.modes : []).filter(
      (mode): mode is Record<string, unknown> =>
        isObject(mode) &&
        (isNumber(mode.rpm) || isNumber(mode.damage_per_second)),
    );
    if (modes.length === 0) push("damagePerShot", damage, ["weapon_damage"]);
    const names = modes.map((mode, index) =>
      isString(mode.mode) && !/PLACEHOLDER/.test(mode.mode)
        ? mode.mode
        : `#${index + 1}`,
    );
    modes.forEach((mode, index) => {
      // Deux modes du même nom (deux rafales) : numérotés « Burst #2 ».
      const name = names[index];
      const twins = names.filter((other) => other === name).length;
      const rank = names
        .slice(0, index)
        .filter((other) => other === name).length;
      const group =
        modes.length > 1
          ? twins > 1
            ? `${name} #${rank + 1}`
            : name
          : undefined;
      const rpm = num(mode.rpm);
      push("fireRate", rpm, ["weapon_firerate"], "RPM", group);
      if (rpm !== undefined)
        push("damagePerShot", damage, ["weapon_damage"], undefined, group);
      // Un rayon (pas de cadence) : son DPS ne dépend que des dégâts.
      push(
        "dps",
        num(mode.damage_per_second),
        rpm !== undefined
          ? ["weapon_damage", "weapon_firerate"]
          : ["weapon_damage"],
        undefined,
        group,
      );
    });
  }

  const salvage = isObject(item.weapon_modifier)
    ? isObject(item.weapon_modifier.salvage)
      ? item.weapon_modifier.salvage
      : {}
    : {};
  push("salvageSpeed", num(salvage.salvage_speed_multiplier), [
    "weapon_hullscraping_speed",
  ]);
  push("salvageRadius", num(salvage.radius_multiplier), [
    "weapon_hullscraping_radius",
  ]);
  const efficiency = num(salvage.extraction_efficiency);
  push(
    "salvageEfficiency",
    efficiency === undefined ? undefined : efficiency * 100,
    ["weapon_hullscraping_efficiency"],
    "%",
  );
  const radiation = isObject(item.radiation_resistance)
    ? item.radiation_resistance
    : {};
  push(
    "radiationDissipation",
    num(radiation.radiation_dissipation_rate),
    ["armor_radiationdissipation"],
    "mRem/s",
  );

  const durability = isObject(item.durability) ? item.durability : {};
  push("health", num(durability.health), ["health_maxhealth"], "HP");
  const shield = isObject(item.shield) ? item.shield : {};
  push(
    "shieldHealth",
    num(shield.max_shield_health) ?? num(shield.max_health),
    ["shield_maxhealth"],
    "HP",
  );
  const powerPlant = isObject(item.power_plant) ? item.power_plant : {};
  push("powerPips", num(powerPlant.power_segment_generation), [
    "itemresource_powergeneration",
  ]);
  const cooler = isObject(item.cooler) ? item.cooler : {};
  push("coolantRating", num(cooler.coolant_segment_generation), [
    "itemresource_coolantgeneration",
  ]);
  const quantum = isObject(item.quantum_drive) ? item.quantum_drive : {};
  const jump = isObject(quantum.standard_jump) ? quantum.standard_jump : {};
  const speed = num(jump.drive_speed);
  push(
    "quantumSpeed",
    speed === undefined ? undefined : speed / 1_000_000,
    ["quantum_speed"],
    "Mm/s",
  );
  push("quantumFuel", num(quantum.quantum_fuel_requirement), [
    "quantum_fuelrequirement",
  ]);
  const radar = isObject(item.radar) ? item.radar : {};
  const aim = isObject(radar.aim_assist) ? radar.aim_assist : {};
  push(
    "aimAssistMin",
    num(aim.distance_min_assignment),
    ["radar_minaimassistdistance"],
    "m",
  );
  push(
    "aimAssistMax",
    num(aim.distance_max_assignment),
    ["radar_maxaimassistdistance"],
    "m",
  );
  const temperature = isObject(item.temperature_resistance)
    ? item.temperature_resistance
    : {};
  push("tempMin", num(temperature.min), ["armor_temperaturemin"], "°C");
  push("tempMax", num(temperature.max), ["armor_temperaturemax"], "°C");
  const tractor = isObject(item.tractor_beam) ? item.tractor_beam : {};
  const range = isObject(tractor.range) ? tractor.range : {};
  const force = isObject(tractor.force) ? tractor.force : {};
  push(
    "tractorForce",
    num(tractor.max_force) ?? num(force.max),
    ["weapon_tractor_force"],
    "N",
  );
  push("tractorMaxDistance", num(range.max), ["weapon_tractor_maxdist"], "m");
  push(
    "tractorFullStrength",
    num(range.full_strength_distance),
    ["weapon_tractor_fullstrengthdist"],
    "m",
  );
  push("tractorMaxVolume", num(force.max_volume), ["weapon_tractor_maxvolume"]);
  return stats;
}

/**
 * Le détail des blueprints demandés, pour leur recette complète. Un détail
 * illisible laisse la fiche sans nouvelle recette (elle garde l'ancienne) et
 * l'import le signale ; trop d'échecs l'arrêtent.
 */
export async function loadWikiRecipes(
  version: string,
  gameIds: string[],
  stats: WikiStats,
  warnings: string[],
): Promise<Map<string, BlueprintRecipe>> {
  const recipes = new Map<string, BlueprintRecipe>();
  const failed: string[] = [];
  const itemsMissing: string[] = [];
  await pool(
    gameIds.map((gameId) => async () => {
      stats.requests += 1;
      try {
        const detail = await fetchJson(
          url(`blueprints/${gameId}`, { version }),
        );
        const recipe = toRecipe(detail);
        if (!recipe) {
          failed.push(gameId);
          return;
        }
        const keys = new Set(
          recipe.components.flatMap((component) =>
            (component.modifiers ?? []).map((modifier) => modifier.key),
          ),
        );
        const itemId = outputItemId(detail);
        if (keys.size > 0 && itemId) {
          // L'objet fabriqué manque parfois au wiki : la recette reste bonne.
          stats.requests += 1;
          try {
            const craftedStats = toCraftedStats(
              await fetchJson(url(`items/${itemId}`, { version })),
              keys,
            );
            if (craftedStats.length > 0) recipe.craftedStats = craftedStats;
          } catch (error) {
            if (!(error instanceof Error)) throw error;
            itemsMissing.push(gameId);
          }
        }
        recipes.set(gameId, recipe);
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        failed.push(gameId);
      }
    }),
  );
  if (itemsMissing.length > 0)
    warnings.push(
      `Statistiques de base : ${itemsMissing.length} objet(s) fabriqué(s) illisible(s), seuls leurs écarts de qualité s'afficheront : ${itemsMissing.join(", ")}`,
    );
  if (failed.length > 0) {
    if (failed.length > Math.max(5, gameIds.length * 0.02)) {
      throw new SourceFormatError(
        `Recettes : ${failed.length} détail(s) de blueprint sur ${gameIds.length} illisible(s) (par ex. ${failed[0]}). Le format de l'API du wiki a probablement changé ; rien n'a été écrit.`,
      );
    }
    warnings.push(
      `Recettes : ${failed.length} détail(s) illisible(s), ces fiches gardent leur recette : ${failed.join(", ")}`,
    );
  }
  return recipes;
}
