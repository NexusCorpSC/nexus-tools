/** Les champs dérivés de l'arbre : ancêtres, compteurs, système. */
import "server-only";
import type { Document, Filter, UpdateFilter } from "mongodb";
import { MAX_PLACE_DEPTH, type PlaceType } from "@/types/places";
import {
  type PlaceDbModel,
  collection,
  withoutUndefined,
} from "@/lib/places/store";

// ─── Champs dérivés ──────────────────────────────────────────────────────────
// Tout ce que `recomputeSubtree` écrit, et que personne d'autre n'écrit.

type TreeNode = {
  slug: string;
  name: string;
  type: PlaceType;
  parentSlug?: string;
  planSize: number;
  /** Un lieu privé : il hérite de l'arbre, mais n'y compte pas. */
  isPrivate: boolean;
  ancestorSlugs?: string[];
  depth?: number;
  path?: string;
  parentName?: string;
  systemSlug?: string;
  systemName?: string;
  bodySlug?: string;
  bodyName?: string;
  childCount?: number;
  shopCount?: number;
  planCount?: number;
};

type Inherited = {
  ancestorSlugs: string[];
  parentName?: string;
  systemSlug?: string;
  systemName?: string;
  bodySlug?: string;
  bodyName?: string;
};

const DERIVED_KEYS = [
  "ancestorSlugs",
  "depth",
  "path",
  "parentName",
  "systemSlug",
  "systemName",
  "bodySlug",
  "bodyName",
  "childCount",
  "shopCount",
  "planCount",
] as const;

async function loadNodes(match: Filter<PlaceDbModel>): Promise<TreeNode[]> {
  return collection()
    .aggregate<TreeNode>([
      { $match: match },
      // `plans` pèse quelques kilo-octets par lieu : on n'en ramène que la
      // taille, qui est tout ce que le recalcul a besoin de savoir.
      {
        $addFields: {
          planSize: { $size: { $ifNull: ["$plans", []] } },
          isPrivate: { $ne: [{ $type: "$privacy" }, "missing"] },
        },
      },
      {
        $project: {
          _id: 0,
          slug: 1,
          name: 1,
          type: 1,
          parentSlug: 1,
          planSize: 1,
          isPrivate: 1,
          ancestorSlugs: 1,
          depth: 1,
          path: 1,
          parentName: 1,
          systemSlug: 1,
          systemName: 1,
          bodySlug: 1,
          bodyName: 1,
          childCount: 1,
          shopCount: 1,
          planCount: 1,
        },
      },
    ])
    .toArray();
}

/**
 * Le sous-arbre, niveau par niveau, en ne suivant que `parentSlug` — le seul
 * champ d'arborescence qui ne soit pas dérivé. Passer par `ancestorSlugs`
 * serait plus court d'une requête, mais un `ancestorSlugs` faux cacherait
 * précisément les lieux qu'on vient réparer.
 */
async function loadSubtree(rootSlug: string): Promise<TreeNode[]> {
  const root = await loadNodes({ slug: rootSlug });
  if (root.length === 0) return [];

  const nodes = [...root];
  let frontier = [rootSlug];
  for (let level = 0; level < MAX_PLACE_DEPTH && frontier.length > 0; level++) {
    const children = await loadNodes({ parentSlug: { $in: frontier } });
    if (children.length === 0) break;
    nodes.push(...children);
    frontier = children.map((child) => child.slug);
  }
  return nodes;
}

/** Les valeurs qu'un lieu apporte à ceux qu'il contient. */
function inheritedFor(node: TreeNode, inherited: Inherited): Inherited {
  const isStar = node.type === "star";
  const isBody = node.type === "planet" || node.type === "moon";
  return {
    ancestorSlugs: [...inherited.ancestorSlugs, node.slug],
    parentName: node.name,
    systemSlug: isStar ? node.slug : inherited.systemSlug,
    systemName: isStar ? node.name : inherited.systemName,
    bodySlug: isBody ? node.slug : inherited.bodySlug,
    bodyName: isBody ? node.name : inherited.bodyName,
  };
}

/**
 * Remonte la chaîne des parents pour savoir ce que le sous-arbre hérite. On
 * relit les documents plutôt que de faire confiance aux champs dérivés du
 * parent : c'est huit lectures au pire, et ça ne propage pas une erreur.
 */
async function ancestryOf(parentSlug?: string): Promise<Inherited> {
  if (!parentSlug) return { ancestorSlugs: [] };

  const chain: TreeNode[] = [];
  const seen = new Set<string>();
  let slug: string | undefined = parentSlug;

  while (slug && chain.length < MAX_PLACE_DEPTH && !seen.has(slug)) {
    seen.add(slug);
    const [node] = await loadNodes({ slug });
    if (!node) break;
    chain.unshift(node);
    slug = node.parentSlug;
  }

  return chain.reduce<Inherited>(
    (inherited, node) => inheritedFor(node, inherited),
    { ancestorSlugs: [] },
  );
}

type Rebuilt = { slug: string; values: Record<string, unknown> };

/**
 * Recalcule tout un sous-arbre en mémoire, puis n'écrit que ce qui a bougé.
 * Pur et idempotent : le relancer sur un arbre à moitié réparé le termine.
 * Renvoie le nombre de lieux réellement modifiés.
 */
async function rebuild(
  nodes: TreeNode[],
  roots: TreeNode[],
  rootInherited: Inherited,
): Promise<number> {
  const byParent = new Map<string, TreeNode[]>();
  for (const node of nodes) {
    if (!node.parentSlug) continue;
    const siblings = byParent.get(node.parentSlug) ?? [];
    siblings.push(node);
    byParent.set(node.parentSlug, siblings);
  }

  const rebuilt: Rebuilt[] = [];

  /** Renvoie le nombre de magasins du sous-arbre, celui-ci compris. */
  function visit(node: TreeNode, inherited: Inherited): number {
    const isStar = node.type === "star";
    const isBody = node.type === "planet" || node.type === "moon";
    const ancestorSlugs = inherited.ancestorSlugs;

    const children = byParent.get(node.slug) ?? [];
    const childInherited = inheritedFor(node, inherited);
    let shopsBelow = 0;
    for (const child of children) shopsBelow += visit(child, childInherited);

    rebuilt.push({
      slug: node.slug,
      values: {
        ancestorSlugs,
        depth: ancestorSlugs.length,
        path: `/${[...ancestorSlugs, node.slug].join("/")}/`,
        parentName: inherited.parentName,
        systemSlug: isStar ? node.slug : inherited.systemSlug,
        systemName: isStar ? node.name : inherited.systemName,
        bodySlug: isBody ? node.slug : inherited.bodySlug,
        bodyName: isBody ? node.name : inherited.bodyName,
        childCount: children.filter((child) => !child.isPrivate).length,
        shopCount: shopsBelow,
        planCount: node.planSize,
      },
    });

    if (node.isPrivate) return 0;
    return shopsBelow + (node.type === "shop" ? 1 : 0);
  }

  for (const root of roots) visit(root, rootInherited);

  const stored = new Map(nodes.map((node) => [node.slug, node]));
  const operations = rebuilt
    .filter(({ slug, values }) => {
      const before = stored.get(slug) as Record<string, unknown> | undefined;
      return DERIVED_KEYS.some(
        (key) => JSON.stringify(before?.[key]) !== JSON.stringify(values[key]),
      );
    })
    .map(({ slug, values }) => {
      const $set = withoutUndefined(values) as Document;
      const $unset = Object.fromEntries(
        DERIVED_KEYS.filter((key) => values[key] === undefined).map((key) => [
          key,
          "",
        ]),
      );
      return {
        updateOne: {
          filter: { slug },
          update: {
            $set,
            ...(Object.keys($unset).length > 0 ? { $unset } : {}),
          } as UpdateFilter<PlaceDbModel>,
        },
      };
    });

  if (operations.length === 0) return 0;
  await collection().bulkWrite(operations, { ordered: false });
  return operations.length;
}

/** Recalcule les champs dérivés d'un lieu et de tout ce qu'il contient. */
export async function recomputeSubtree(rootSlug: string): Promise<number> {
  const nodes = await loadSubtree(rootSlug);
  const root = nodes.find((node) => node.slug === rootSlug);
  if (!root) return 0;

  return rebuild(nodes, [root], await ancestryOf(root.parentSlug));
}

/**
 * Repart de zéro sur tout le catalogue, en ne suivant que `parentSlug`. C'est
 * ce que lance la fin d'un import — qui insère les lieux dans le désordre — et
 * c'est le bouton de réparation quand un arbre a l'air faux.
 */
export async function recomputeAllPlaces(): Promise<number> {
  const nodes = await loadNodes({});
  const known = new Set(nodes.map((node) => node.slug));
  // Un lieu dont le parent a disparu est traité comme une racine plutôt que
  // laissé de côté : mieux vaut un lieu mal rangé qu'un lieu introuvable.
  const roots = nodes.filter(
    (node) => !node.parentSlug || !known.has(node.parentSlug),
  );
  return rebuild(nodes, roots, { ancestorSlugs: [] });
}
