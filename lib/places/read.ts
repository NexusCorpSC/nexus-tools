/** La lecture des lieux : listes, fiches, arbre, facettes, NPS. */
import "server-only";
import type { Document, Filter } from "mongodb";
import {
  MAX_PLACE_PAGE_SIZE,
  MAX_PLACE_TREE_NODES,
  type NpsBody,
  type NpsResponse,
  PLACE_PAGE_SIZE,
  type Place,
  type PlaceAncestor,
  type PlaceDetails,
  type PlaceFacets,
  type PlacePlan,
  type PlacePlanOrigin,
  type PlacePlansResponse,
  type PlaceService,
  type PlaceSummary,
  type PlaceTreeNode,
  type PlaceTreeResponse,
  type PlaceType,
  type StoredPlacePlan,
  isPlacePlanRef,
  isPlaceService,
  isPlaceSort,
  isPlaceType,
} from "@/types/places";
import {
  PUBLIC_PLACES,
  type PlaceDbModel,
  SUMMARY_PROJECTION,
  collection,
  escapeRegex,
  withoutUndefined,
} from "@/lib/places/store";

export type PlaceFilters = {
  query?: string;
  type?: string;
  system?: string;
  body?: string;
  service?: string;
  /** Les lieux contenus directement par celui-ci. */
  parent?: string;
  /** Tout le sous-arbre de celui-ci, lui exclu. */
  under?: string;
  sort?: string;
  limit?: number;
  page?: number;
};

function buildFilter(filters: PlaceFilters): Filter<PlaceDbModel> {
  const conditions: Filter<PlaceDbModel>[] = [PUBLIC_PLACES];

  const query = filters.query?.trim();
  if (query) {
    const matcher = { $regex: escapeRegex(query), $options: "i" };
    conditions.push({
      $or: [
        { name: matcher },
        { description: matcher },
        { parentName: matcher },
        { systemName: matcher },
        { bodyName: matcher },
      ],
    });
  }

  if (filters.type && isPlaceType(filters.type)) {
    conditions.push({ type: filters.type });
  }
  if (filters.system) conditions.push({ systemSlug: filters.system });
  if (filters.body) conditions.push({ bodySlug: filters.body });
  if (filters.service && isPlaceService(filters.service)) {
    conditions.push({ services: filters.service });
  }
  if (filters.parent) conditions.push({ parentSlug: filters.parent });
  if (filters.under) conditions.push({ ancestorSlugs: filters.under });

  return { $and: conditions };
}

function buildSort(sort?: string): Document {
  const key = sort && isPlaceSort(sort) ? sort : "name";
  if (key === "children") return { childCount: -1, name: 1 };
  if (key === "plans") return { planCount: -1, name: 1 };
  return { name: 1 };
}

export async function filterPlaces(
  filters: PlaceFilters = {},
): Promise<{ places: PlaceSummary[]; total: number }> {
  const limit = Math.max(
    1,
    Math.min(MAX_PLACE_PAGE_SIZE, filters.limit ?? PLACE_PAGE_SIZE),
  );
  const page = Math.max(1, filters.page ?? 1);
  const filter = buildFilter(filters);
  const query = filters.query?.trim();
  const byName =
    !filters.sort || !isPlaceSort(filters.sort) || filters.sort === "name";

  const [places, total] = await Promise.all([
    query && byName
      ? collection()
          .aggregate(
            [
              { $match: filter },
              { $addFields: { _rank: nameRank(query) } },
              { $sort: { _rank: 1, name: 1 } },
              { $skip: (page - 1) * limit },
              { $limit: limit },
              { $project: SUMMARY_PROJECTION },
            ],
            { collation: NAME_COLLATION },
          )
          .toArray()
      : collection()
          .find(filter, { projection: SUMMARY_PROJECTION })
          .sort(buildSort(filters.sort))
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
    collection().countDocuments(filter),
  ]);

  return { places: places as PlaceSummary[], total };
}

/** Trie les noms sans tenir compte de la casse : « microTech » parmi les M. */
const NAME_COLLATION = { locale: "en", strength: 2 } as const;

/**
 * Un lieu dont le nom répond passe devant ceux qui ne répondent que par leur
 * parent, leur corps ou leur système. Sans cela, taper « Microtec » rendait
 * d'abord les dizaines de lieux contenus dans microTech, et la limite coupait
 * la planète elle-même. Nom exact, puis début du nom, puis nom qui contient.
 */
function nameRank(query: string): Document {
  const escaped = escapeRegex(query);
  const matches = (regex: string) => ({
    $regexMatch: { input: "$name", regex, options: "i" },
  });
  return {
    $switch: {
      branches: [
        { case: matches(`^${escaped}$`), then: 0 },
        { case: matches(`^${escaped}`), then: 1 },
        { case: matches(escaped), then: 2 },
      ],
      default: 3,
    },
  };
}

/**
 * La vue arborescente : les lieux qui répondent au filtre, plus ceux qui les
 * contiennent, à afficher estompés. Deux requêtes et aucune récursion — le tri
 * sur `path` rend déjà la liste dans l'ordre de parcours de l'arbre.
 */
export async function listPlaceTree(
  filters: PlaceFilters = {},
): Promise<PlaceTreeResponse> {
  const matches = await collection()
    .find(buildFilter(filters), {
      projection: { _id: 0, slug: 1, ancestorSlugs: 1 },
    })
    .limit(MAX_PLACE_TREE_NODES)
    .toArray();

  const total = await collection().countDocuments(buildFilter(filters));
  const matched = new Set(matches.map((place) => place.slug));
  const needed = new Set(matched);
  for (const place of matches) {
    for (const ancestor of place.ancestorSlugs ?? []) needed.add(ancestor);
  }

  const nodes = await collection()
    .find(
      { slug: { $in: [...needed] }, ...PUBLIC_PLACES },
      { projection: SUMMARY_PROJECTION },
    )
    .sort({ path: 1 })
    .toArray();

  return {
    nodes: nodes.map((node) => ({
      ...(node as PlaceSummary),
      matched: matched.has(node.slug),
    })) as PlaceTreeNode[],
    total,
    truncated: total > matches.length,
  };
}

export async function getPlaceBySlug(slug: string): Promise<Place | null> {
  const place = await collection().findOne(
    { slug, ...PUBLIC_PLACES },
    { projection: { _id: 0 } },
  );
  return place ?? null;
}

/**
 * Les lieux que les repères d'une liste de plans ouvrent. Résolus en une
 * requête : le visualiseur en tire le nom, le type — qui décide de l'allure de
 * la pastille — et de quoi savoir si la descente mène quelque part.
 */
async function resolveMarkerTargets(
  plans: PlacePlan[] | undefined,
): Promise<PlaceSummary[]> {
  const slugs = Array.from(
    new Set(
      (plans ?? []).flatMap((plan) =>
        plan.markers
          .map((marker) => marker.targetSlug)
          .filter((slug): slug is string => !!slug),
      ),
    ),
  );
  if (slugs.length === 0) return [];

  const targets = await collection()
    .find(
      { slug: { $in: slugs }, ...PUBLIC_PLACES },
      { projection: SUMMARY_PROJECTION },
    )
    .toArray();
  return targets as PlaceSummary[];
}

/**
 * Remplace chaque emprunt par le plan de sa source, en une requête quel que
 * soit leur nombre. C'est ici, et nulle part ailleurs, que « le plan de
 * Phoenix-I » devient un plan affichable sur Phoenix-II — donc une correction
 * chez la source se voit partout dès la lecture suivante, sans rien recopier.
 *
 * Un emprunt dont la source a disparu, ou dont le plan visé n'existe plus,
 * n'est pas rendu : mieux vaut un plan de moins qu'un plan faux. L'éditeur, lui,
 * lit la forme brute et peut donc encore montrer l'emprunt cassé pour le retirer.
 */
async function resolvePlans(
  plans: StoredPlacePlan[] | undefined,
): Promise<PlacePlan[]> {
  const stored = plans ?? [];
  const refs = stored.filter(isPlacePlanRef);
  if (refs.length === 0) return stored as PlacePlan[];

  const sources = await collection()
    .find({
      slug: { $in: [...new Set(refs.map((ref) => ref.sourceSlug))] },
      ...PUBLIC_PLACES,
    })
    .project<{ slug: string; name: string; plans?: StoredPlacePlan[] }>({
      _id: 0,
      slug: 1,
      name: 1,
      plans: 1,
    })
    .toArray();
  const bySlug = new Map(sources.map((source) => [source.slug, source]));

  return stored
    .map((plan): PlacePlan | null => {
      if (!isPlacePlanRef(plan)) return plan;

      const source = bySlug.get(plan.sourceSlug);
      // Un emprunt ne vise qu'un plan possédé : chercher parmi eux seulement
      // suffit à interdire les chaînes, sans avoir à les suivre.
      const original = source?.plans?.find(
        (candidate): candidate is PlacePlan =>
          !isPlacePlanRef(candidate) && candidate.id === plan.sourcePlanId,
      );
      if (!source || !original) return null;

      return {
        ...original,
        // L'identité locale l'emporte : c'est elle que porte l'ancre `?plan=`.
        // Le nom, lui, reste celui de la source : un libellé propre à
        // l'emprunteur serait un champ de plus à tenir à jour le jour où la
        // source se renomme, pour un gain qu'aucun cas n'a réclamé.
        id: plan.id,
        borrowedFrom: {
          slug: source.slug,
          name: source.name,
          planId: original.id,
        } satisfies PlacePlanOrigin,
      };
    })
    .filter((plan): plan is PlacePlan => plan !== null);
}

export async function getPlaceDetails(
  slug: string,
): Promise<PlaceDetails | null> {
  const place = await getPlaceBySlug(slug);
  if (!place) return null;

  const plans = await resolvePlans(place.plans);
  const [ancestors, children, shops, planTargets] = await Promise.all([
    collection()
      .find({ slug: { $in: place.ancestorSlugs ?? [] } })
      .project<PlaceAncestor>({ _id: 0, slug: 1, name: 1, type: 1 })
      .toArray(),
    collection()
      .find(
        { parentSlug: slug, ...PUBLIC_PLACES },
        { projection: SUMMARY_PROJECTION },
      )
      .sort({ name: 1 })
      .toArray(),
    // Les magasins de Lorville se tiennent dans ses quartiers, pas sous elle :
    // la fiche interroge tout le sous-arbre.
    collection()
      .find(
        { ancestorSlugs: slug, type: "shop", ...PUBLIC_PLACES },
        { projection: SUMMARY_PROJECTION },
      )
      .sort({ name: 1 })
      .toArray(),
    resolveMarkerTargets(plans),
  ]);

  const ordered = (place.ancestorSlugs ?? [])
    .map((ancestorSlug) => ancestors.find((node) => node.slug === ancestorSlug))
    .filter((node): node is PlaceAncestor => !!node);

  return {
    ...place,
    plans,
    ancestors: ordered,
    children: children as PlaceSummary[],
    shops: shops as PlaceSummary[],
    planTargets,
  };
}

/**
 * Un relevé précis, nommé par son lieu — ce que demande qui veut s'en servir
 * ailleurs qu'ici.
 *
 * Rendre le lieu avec le plan n'est pas du confort : un appelant qui veut
 * étiqueter le relevé (« Lorville › Teasa Spaceport ») aurait sinon à relire
 * le lieu juste pour son nom.
 *
 * L'emprunt est résolu comme partout — une carte empruntée rend l'image de sa
 * source — mais le lieu rendu est celui qu'on a demandé, pas le prêteur :
 * c'est Lazarus Complex Tithonus qu'on regarde, même si le relevé vient de
 * Phoenix.
 */
export async function getPlacePlan(
  slug: string,
  planId: string,
): Promise<{ place: { slug: string; name: string }; plan: PlacePlan } | null> {
  const place = await collection().findOne(
    { slug, ...PUBLIC_PLACES },
    { projection: { _id: 0, slug: 1, name: 1, plans: 1 } },
  );
  if (!place) return null;

  const plan = (await resolvePlans(place.plans)).find(
    (candidate) => candidate.id === planId,
  );
  if (!plan) return null;

  return { place: { slug: place.slug, name: place.name }, plan };
}

/** Ce qu'il faut pour afficher le plan d'un lieu voisin, et rien de plus. */
export async function getPlacePlans(
  slug: string,
): Promise<PlacePlansResponse | null> {
  const place = await collection().findOne(
    { slug, ...PUBLIC_PLACES },
    {
      projection: {
        _id: 0,
        slug: 1,
        name: 1,
        type: 1,
        ancestorSlugs: 1,
        plans: 1,
      },
    },
  );
  if (!place) return null;

  const plans = await resolvePlans(place.plans);
  const [ancestors, targets] = await Promise.all([
    collection()
      .find({ slug: { $in: place.ancestorSlugs ?? [] } })
      .project<PlaceAncestor>({ _id: 0, slug: 1, name: 1, type: 1 })
      .toArray(),
    resolveMarkerTargets(plans),
  ]);

  return {
    slug: place.slug,
    name: place.name,
    type: place.type,
    ancestorSlugs: place.ancestorSlugs ?? [],
    ancestors: (place.ancestorSlugs ?? [])
      .map((ancestorSlug) =>
        ancestors.find((node) => node.slug === ancestorSlug),
      )
      .filter((node): node is PlaceAncestor => !!node),
    plans,
    targets,
  };
}

/** Les planètes et lunes que le NPS connaît, sans les lieux relevés. */
export async function getNpsBodies(): Promise<NpsBody[]> {
  const bodies = await collection()
    .find(
      { celestial: { $exists: true }, ...PUBLIC_PLACES },
      {
        projection: {
          _id: 0,
          slug: 1,
          name: 1,
          systemSlug: 1,
          systemName: 1,
          celestial: 1,
        },
      },
    )
    .toArray();
  return bodies.map(({ slug, name, systemSlug, systemName, celestial }) =>
    withoutUndefined({ slug, name, systemSlug, systemName, ...celestial! }),
  );
}

/**
 * Tout ce dont le NPS a besoin pour se repérer : les corps célestes et les
 * lieux relevés. D'un bloc, parce que l'app calcule de son côté — la distance
 * au lieu le plus proche demande de les avoir tous — et que les lieux relevés
 * se comptent en centaines, pas en milliers.
 */
export async function getNpsData(): Promise<NpsResponse> {
  const [bodies, places] = await Promise.all([
    getNpsBodies(),
    collection()
      .find(
        { position: { $exists: true }, ...PUBLIC_PLACES },
        {
          projection: {
            _id: 0,
            slug: 1,
            name: 1,
            type: 1,
            systemSlug: 1,
            systemName: 1,
            bodyName: 1,
            parentName: 1,
            position: 1,
          },
        },
      )
      .sort({ path: 1 })
      .toArray(),
  ]);

  return {
    bodies,
    places: places.map(
      ({
        slug,
        name,
        type,
        systemSlug,
        systemName,
        bodyName,
        parentName,
        position,
      }) =>
        withoutUndefined({
          slug,
          name,
          type,
          systemSlug,
          systemName,
          bodyName,
          parentName,
          position: position!,
        }),
    ),
  };
}

export async function getPlaceFacets(): Promise<PlaceFacets> {
  const [facets] = await collection()
    .aggregate<{
      types: { _id: PlaceType; count: number }[];
      systems: { _id: string; name?: string }[];
      bodies: { _id: string; name?: string; systemSlug?: string }[];
      services: { _id: PlaceService; count: number }[];
    }>([
      { $match: PUBLIC_PLACES },
      {
        $facet: {
          types: [
            { $group: { _id: "$type", count: { $sum: 1 } } },
            { $sort: { _id: 1 } },
          ],
          systems: [
            { $match: { systemSlug: { $nin: [null, ""] } } },
            { $group: { _id: "$systemSlug", name: { $first: "$systemName" } } },
            { $sort: { name: 1 } },
          ],
          bodies: [
            { $match: { bodySlug: { $nin: [null, ""] } } },
            {
              $group: {
                _id: "$bodySlug",
                name: { $first: "$bodyName" },
                systemSlug: { $first: "$systemSlug" },
              },
            },
            { $sort: { name: 1 } },
          ],
          services: [{ $unwind: "$services" }, { $sortByCount: "$services" }],
        },
      },
    ])
    .toArray();

  return {
    types: (facets?.types ?? []).map((entry) => ({
      value: entry._id,
      count: entry.count,
    })),
    systems: (facets?.systems ?? []).map((entry) => ({
      slug: entry._id,
      name: entry.name ?? entry._id,
    })),
    bodies: (facets?.bodies ?? []).map((entry) => ({
      slug: entry._id,
      name: entry.name ?? entry._id,
      systemSlug: entry.systemSlug,
    })),
    services: (facets?.services ?? []).map((entry) => ({
      value: entry._id,
      count: entry.count,
    })),
  };
}

/**
 * `only` restreint l'écriture à ces champs : une contribution ne touche que ce
 * qu'elle a changé, et une modification faite entre-temps sur un autre champ
 * survit à sa publication. Le reste de `input` n'est alors que validé.
 */
/** Les lieux demandés, dans l'ordre des slugs — les inconnus sont sautés. */
export async function getPlacesBySlugs(
  slugs: string[] | undefined,
): Promise<
  Pick<
    Place,
    "slug" | "name" | "type" | "systemName" | "bodyName" | "parentName"
  >[]
> {
  if (!slugs?.length) return [];
  const found = await collection()
    .find(
      { slug: { $in: slugs }, ...PUBLIC_PLACES },
      {
        projection: {
          _id: 0,
          slug: 1,
          name: 1,
          type: 1,
          systemName: 1,
          bodyName: 1,
          parentName: 1,
        },
      },
    )
    .toArray();
  const bySlug = new Map(found.map((place) => [place.slug, place]));
  return slugs.flatMap((slug) => {
    const place = bySlug.get(slug);
    return place ? [place] : [];
  });
}
