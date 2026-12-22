/** L'écriture des lieux : création, modification, images, plans, import. */
import "server-only";
import type { Document, Filter, UpdateFilter } from "mongodb";
import {
  MAX_BULK_IMAGE_PLACES,
  MAX_PLACE_DEPTH,
  MAX_PLACE_NAME_LENGTH,
  type Place,
  type PlaceSourceName,
  type StoredPlacePlan,
  isPlacePlanRef,
  toPlaceSlug,
} from "@/types/places";
import {
  PUBLIC_PLACES,
  type PlaceDbModel,
  collection,
  isDuplicateKeyError,
  optionalUrl,
  text,
  withoutUndefined,
} from "@/lib/places/store";
import {
  type NormalizedPlace,
  type PlaceInput,
  normalizePlaceInput,
  normalizePlans,
} from "@/lib/places/input";
import { recomputeSubtree } from "@/lib/places/tree";
import { getPlaceBySlug } from "@/lib/places/read";

// ─── Écriture ────────────────────────────────────────────────────────────────

/** Pourquoi un parent est refusé : les contributions le traduisent. */
export class PlaceParentError extends Error {
  constructor(
    readonly reason: "self" | "cycle" | "unknown" | "depth",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Ce que le lieu contient sous lui, en niveaux : 0 pour un lieu sans enfant.
 * Tous les lieux comptent, privés compris : ils descendent avec lui.
 */
async function subtreeHeight(slug: string): Promise<number> {
  const [place, deepest] = await Promise.all([
    collection().findOne({ slug }, { projection: { _id: 0, depth: 1 } }),
    collection().findOne(
      { ancestorSlugs: slug },
      { projection: { _id: 0, depth: 1 }, sort: { depth: -1 } },
    ),
  ]);
  if (!place || !deepest) return 0;
  return Math.max(0, (deepest.depth ?? 0) - (place.depth ?? 0));
}

/**
 * Un lieu ne peut pas se contenir lui-même, ni contenir celui qui le contient,
 * ni s'enfoncer indéfiniment — lui et tout ce qu'il contient. Vérifié avant
 * toute écriture de `parentSlug` : une boucle rendrait `recomputeSubtree`
 * infini et l'arbre inaffichable, et un lieu trop profond échapperait à
 * `loadSubtree`.
 */
export async function assertParentIsSound(
  slug: string,
  parentSlug: string | undefined,
): Promise<void> {
  if (!parentSlug) return;
  if (parentSlug === slug) {
    throw new PlaceParentError(
      "self",
      "Un lieu ne peut pas être contenu dans lui-même",
    );
  }

  const parent = await collection().findOne(
    { slug: parentSlug, ...PUBLIC_PLACES },
    { projection: { _id: 0, slug: 1, ancestorSlugs: 1, depth: 1 } },
  );
  if (!parent) {
    throw new PlaceParentError(
      "unknown",
      `Le lieu « ${parentSlug} » n'existe pas`,
    );
  }
  if ((parent.ancestorSlugs ?? []).includes(slug)) {
    throw new PlaceParentError(
      "cycle",
      "Un lieu ne peut pas être contenu dans l'un des lieux qu'il contient",
    );
  }
  if ((parent.depth ?? 0) + 1 + (await subtreeHeight(slug)) > MAX_PLACE_DEPTH) {
    throw new PlaceParentError(
      "depth",
      `L'arborescence des lieux est limitée à ${MAX_PLACE_DEPTH} niveaux`,
    );
  }
}

function duplicateSlugError(slug: string, name: string): Error {
  return Object.assign(
    new Error(`Un lieu utilise déjà le slug « ${slug} » (${name})`),
    { code: 11000 },
  );
}

export async function createPlace(input: PlaceInput): Promise<Place> {
  const normalized = normalizePlaceInput(input);
  await assertParentIsSound(normalized.slug, normalized.parentSlug);

  const { nanoid } = await import("nanoid");
  const now = new Date().toISOString();
  const place: Place = {
    ...normalized,
    id: nanoid(),
    // Valeurs d'attente : `recomputeSubtree` les remplace juste après, et une
    // insertion qui échoue n'aura rien laissé d'à moitié calculé.
    ancestorSlugs: [],
    depth: 0,
    path: `/${normalized.slug}/`,
    childCount: 0,
    shopCount: 0,
    planCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await collection().insertOne(withoutUndefined(place) as PlaceDbModel);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      const { keyPattern } = error as { keyPattern?: Record<string, unknown> };
      throw Object.assign(
        new Error(
          keyPattern && "source.id" in keyPattern
            ? `Un lieu importé porte déjà la provenance de « ${place.name} »`
            : `Un lieu utilise déjà le slug « ${place.slug} »`,
        ),
        { code: 11000, keyPattern },
      );
    }
    throw error;
  }

  await recomputeSubtree(place.slug);
  if (place.parentSlug) await refreshChildCount(place.parentSlug);

  return (await getPlaceBySlug(place.slug)) ?? place;
}

/** Recompte les enfants d'un lieu depuis la base plutôt qu'avec un `$inc`. */
async function refreshChildCount(slug: string): Promise<void> {
  const childCount = await collection().countDocuments({
    parentSlug: slug,
    ...PUBLIC_PLACES,
  });
  await collection().updateOne({ slug }, { $set: { childCount } });
}

/** Les services d'un lieu confirmés tels quels par un joueur. */
export async function confirmPlaceServices(
  slug: string,
  at: Date,
): Promise<boolean> {
  const { matchedCount } = await collection().updateOne(
    { slug },
    { $set: { servicesConfirmedAt: at.toISOString() } },
  );
  return matchedCount > 0;
}

export async function updatePlace(
  currentSlug: string,
  input: PlaceInput,
  options: { only?: (keyof PlaceInput)[] } = {},
): Promise<Place> {
  const normalized = normalizePlaceInput(input);
  const before = await getPlaceBySlug(currentSlug);
  if (!before) throw new Error("Lieu introuvable");

  await assertParentIsSound(normalized.slug, normalized.parentSlug);

  const entries = (
    Object.entries(normalized) as [keyof NormalizedPlace, unknown][]
  )
    .filter(
      ([key]) => !options.only || (options.only as string[]).includes(key),
    )
    // La position n'est écrite que par qui l'envoie : le formulaire d'un lieu
    // ne la montre pas, et l'enregistrer ne doit pas effacer un relevé.
    .filter(([key]) => key !== "position" || "position" in input);

  // Un champ vidé par le formulaire est retiré plutôt qu'écrit à `undefined`
  // (que le driver stockerait en `null`), sinon l'ancienne valeur survivrait à
  // l'édition censée l'effacer. La provenance fait exception : le formulaire ne
  // l'envoie jamais, et l'écraser transformerait un lieu importé en lieu saisi
  // à la main, que le prochain import recréerait en double.
  const $set: Document = withoutUndefined(
    Object.fromEntries(entries.filter(([, value]) => value !== undefined)),
  ) as Document;
  const $unset: Document = Object.fromEntries(
    entries
      .filter(([key, value]) => value === undefined && key !== "source")
      .map(([key]) => [key, ""]),
  );

  try {
    const updated = await collection().findOneAndUpdate(
      { slug: currentSlug },
      {
        $set: { ...$set, updatedAt: new Date().toISOString() },
        ...(Object.keys($unset).length > 0 ? { $unset } : {}),
      } as UpdateFilter<PlaceDbModel>,
      { returnDocument: "after", projection: { _id: 0 } },
    );
    if (!updated) throw new Error("Lieu introuvable");
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateSlugError(normalized.slug, normalized.name);
    }
    throw error;
  }

  if (normalized.slug !== currentSlug) {
    // Le slug est l'adresse de la fiche : les lieux contenus le portent dans
    // leur chaîne d'ancêtres, et des repères de plan pointent dessus.
    await collection().updateMany(
      { parentSlug: currentSlug },
      { $set: { parentSlug: normalized.slug } },
    );
    await collection().updateMany(
      { "plans.markers.targetSlug": currentSlug },
      { $set: { "plans.$[].markers.$[marker].targetSlug": normalized.slug } },
      { arrayFilters: [{ "marker.targetSlug": currentSlug }] },
    );
    // Et les lieux qui lui empruntent un plan le désignent par son slug.
    await collection().updateMany(
      { "plans.sourceSlug": currentSlug },
      { $set: { "plans.$[plan].sourceSlug": normalized.slug } },
      { arrayFilters: [{ "plan.sourceSlug": currentSlug }] },
    );
  }

  await recomputeSubtree(normalized.slug);
  if (before.parentSlug && before.parentSlug !== normalized.parentSlug) {
    await refreshChildCount(before.parentSlug);
  }
  if (normalized.parentSlug) await refreshChildCount(normalized.parentSlug);

  return (await getPlaceBySlug(normalized.slug)) as Place;
}

/**
 * Supprimer un lieu qui en contient d'autres orphelinerait tout un sous-arbre :
 * on refuse, et l'administrateur déplace ou supprime le contenu d'abord.
 */
export async function deletePlace(slug: string): Promise<boolean> {
  const place = await getPlaceBySlug(slug);
  if (!place) return false;

  const childCount = await collection().countDocuments({
    parentSlug: slug,
    ...PUBLIC_PLACES,
  });
  if (childCount > 0) {
    throw new Error(
      `« ${place.name} » contient ${childCount} lieu${childCount > 1 ? "x" : ""} : videz-le avant de le supprimer`,
    );
  }

  // Ses plans sont peut-être affichés ailleurs. Les emporter ferait disparaître
  // un plan chez des lieux que personne n'a touchés.
  const borrowers = await borrowersOf(slug);
  if (borrowers.length > 0) {
    const names = borrowers.map((borrower) => borrower.name);
    throw new Error(
      `${andList(names)} emprunte${names.length > 1 ? "nt" : ""} un plan de « ${place.name} » : détachez-les avant de le supprimer`,
    );
  }

  const { deletedCount } = await collection().deleteOne({ slug });
  if (!deletedCount) return false;

  // Les repères qui l'ouvraient n'ouvrent plus rien : ils partent avec lui.
  await collection().updateMany({ "plans.markers.targetSlug": slug }, {
    $pull: { "plans.$[].markers": { targetSlug: slug } },
  } as UpdateFilter<PlaceDbModel>);
  if (place.parentSlug) await refreshChildCount(place.parentSlug);
  // Les lieux privés qu'il contenait — personne d'autre ne les voyait, ils ne
  // bloquaient donc pas la suppression — remontent d'un cran.
  const privateChildren = await collection().updateMany(
    { parentSlug: slug, privacy: { $exists: true } },
    place.parentSlug
      ? { $set: { parentSlug: place.parentSlug } }
      : { $unset: { parentSlug: "" } },
  );
  if (privateChildren.modifiedCount > 0 && place.parentSlug) {
    await recomputeSubtree(place.parentSlug);
  }

  return true;
}

/**
 * Pose la vignette d'un lieu, et rien d'autre. Passer par `updatePlace`
 * obligerait à lui repasser toute la fiche, et un champ oublié en chemin
 * serait effacé — l'import d'images n'a pas à connaître le reste.
 *
 * Une URL refusée lève, elle ne rend pas `false` : le booléen ne répond qu'à
 * « le lieu existait-il ? ». Les confondre ferait passer un bogue d'appelant
 * pour un slug manquant, et c'est le mauvais endroit où aller chercher.
 */
export async function setPlaceImage(
  slug: string,
  imageUrl: string,
): Promise<boolean> {
  const url = optionalUrl(imageUrl);
  if (!url) throw new Error(`URL d'image invalide : ${imageUrl}`);

  const { matchedCount } = await collection().updateOne(
    { slug },
    { $set: { imageUrl: url, updatedAt: new Date().toISOString() } },
  );
  return matchedCount > 0;
}

/**
 * Pose la même vignette sur plusieurs lieux d'un coup — toutes les stations
 * d'une même famille, par exemple. Rend les slugs réellement touchés : un
 * slug inconnu est sauté plutôt que de faire échouer le lot, et l'appelant
 * n'a à revalider que ce qui a bougé.
 *
 * Comme `setPlaceImage`, la vignette posée est celle d'un admin : la première
 * image contribuée ne la remplacera pas.
 */
export async function setPlacesImage(
  slugs: string[],
  imageUrl: string,
): Promise<string[]> {
  const url = optionalUrl(imageUrl);
  if (!url) throw new Error(`URL d'image invalide : ${imageUrl}`);

  const wanted = [...new Set(slugs)];
  if (wanted.length > MAX_BULK_IMAGE_PLACES) {
    throw new Error(
      `Pas plus de ${MAX_BULK_IMAGE_PLACES} lieux à la fois (${wanted.length} demandés)`,
    );
  }
  if (wanted.length === 0) return [];

  const found = await collection()
    .find({ slug: { $in: wanted }, ...PUBLIC_PLACES })
    .project<{ slug: string }>({ _id: 0, slug: 1 })
    .toArray();
  const touched = found.map((place) => place.slug);
  if (touched.length === 0) return [];

  await collection().updateMany(
    { slug: { $in: touched } },
    { $set: { imageUrl: url, updatedAt: new Date().toISOString() } },
  );
  return touched;
}

/**
 * Pose la vignette d'un lieu qui n'en a pas encore. Conditionnelle en base :
 * une vignette posée entre-temps, par un admin ou une autre publication, reste.
 */
export async function setPlaceImageIfMissing(
  slug: string,
  imageUrl: string,
): Promise<boolean> {
  const url = optionalUrl(imageUrl);
  if (!url) throw new Error(`URL d'image invalide : ${imageUrl}`);

  const { modifiedCount } = await collection().updateOne(
    {
      slug,
      $or: [
        { imageUrl: { $exists: false } },
        { imageUrl: { $type: "null" } },
        { imageUrl: "" },
      ],
    },
    { $set: { imageUrl: url, updatedAt: new Date().toISOString() } },
  );
  return modifiedCount > 0;
}

/**
 * Retire la vignette d'un lieu si c'est encore celle-là. Une image retirée de
 * la galerie ne doit pas rester affichée en tête de fiche, mais une vignette
 * changée entre-temps n'est pas la sienne.
 */
export async function clearPlaceImageIf(
  slug: string,
  imageUrl: string,
): Promise<boolean> {
  const { modifiedCount } = await collection().updateOne(
    { slug, imageUrl },
    { $unset: { imageUrl: "" }, $set: { updatedAt: new Date().toISOString() } },
  );
  return modifiedCount > 0;
}

/** Les lieux qui empruntent un plan à celui-ci, avec les plans qu'ils visent. */
async function borrowersOf(
  slug: string,
): Promise<{ name: string; planIds: string[] }[]> {
  const borrowers = await collection()
    .find({ "plans.sourceSlug": slug })
    .project<{ slug: string; name: string; plans?: StoredPlacePlan[] }>({
      _id: 0,
      slug: 1,
      name: 1,
      plans: 1,
    })
    .toArray();

  return borrowers
    .filter((borrower) => borrower.slug !== slug)
    .map((borrower) => ({
      name: borrower.name,
      planIds: (borrower.plans ?? [])
        .filter(isPlacePlanRef)
        .filter((ref) => ref.sourceSlug === slug)
        .map((ref) => ref.sourcePlanId),
    }));
}

function andList(names: string[]): string {
  return names.length > 2
    ? `${names.slice(0, 2).join(", ")} et ${names.length - 2} autre${names.length > 3 ? "s" : ""}`
    : names.join(" et ");
}

/**
 * Deux vérifications qu'on ne peut pas faire dans un normaliseur pur, parce
 * qu'elles regardent les autres lieux.
 *
 * Un emprunt doit viser un plan qui existe et qui est possédé : on refuse
 * plutôt que d'écrire une référence morte, qui ne se verrait qu'à l'affichage,
 * sous la forme d'un plan manquant sans explication.
 *
 * Et une source ne retire pas un plan que d'autres affichent. C'est le prix de
 * la référence : sans ce garde-fou, corriger ses propres plans ferait
 * silencieusement disparaître celui de dix voisins.
 */
async function assertPlansAreSafe(
  slug: string,
  plans: StoredPlacePlan[],
): Promise<void> {
  const refs = plans.filter(isPlacePlanRef);
  if (refs.length > 0) {
    const sources = await collection()
      .find({
        slug: { $in: [...new Set(refs.map((ref) => ref.sourceSlug))] },
        ...PUBLIC_PLACES,
      })
      .project<{ slug: string; plans?: StoredPlacePlan[] }>({
        _id: 0,
        slug: 1,
        plans: 1,
      })
      .toArray();
    const bySlug = new Map(sources.map((source) => [source.slug, source]));

    for (const ref of refs) {
      const owned = bySlug
        .get(ref.sourceSlug)
        ?.plans?.some(
          (candidate) =>
            !isPlacePlanRef(candidate) && candidate.id === ref.sourcePlanId,
        );
      if (!owned) {
        throw new Error(
          `Le plan emprunté à « ${ref.sourceSlug} » n'existe plus, ou n'est lui-même qu'un emprunt`,
        );
      }
    }
  }

  const kept = new Set(
    plans.filter((plan) => !isPlacePlanRef(plan)).map((plan) => plan.id),
  );
  const orphaned = (await borrowersOf(slug)).filter((borrower) =>
    borrower.planIds.some((planId) => !kept.has(planId)),
  );
  if (orphaned.length > 0) {
    const names = orphaned.map((borrower) => borrower.name);
    throw new Error(
      `${andList(names)} affiche${names.length > 1 ? "nt" : ""} un de ces plans : détachez-les avant de le retirer`,
    );
  }
}

/** Les plans sont remplacés en bloc : l'éditeur envoie toujours l'état complet. */
export async function savePlacePlans(
  slug: string,
  plans: unknown,
  options: {
    /**
     * Le `updatedAt` du lieu lu avant de calculer `plans` : si quelqu'un a
     * écrit entre-temps, on lève `PlansChangedError` plutôt que d'écraser
     * ses plans. `null` pour un lieu qui n'en a jamais eu.
     */
    expectedUpdatedAt?: string | null;
  } = {},
): Promise<Place> {
  const normalized = normalizePlans(plans, slug);
  await assertPlansAreSafe(slug, normalized);

  const guard =
    options.expectedUpdatedAt === undefined
      ? {}
      : options.expectedUpdatedAt === null
        ? { updatedAt: { $exists: false } }
        : { updatedAt: options.expectedUpdatedAt };
  const updated = await collection().findOneAndUpdate(
    { slug, ...guard } as Filter<PlaceDbModel>,
    {
      $set: {
        plans: normalized,
        planCount: normalized.length,
        updatedAt: new Date().toISOString(),
      },
    },
    { returnDocument: "after", projection: { _id: 0 } },
  );
  if (!updated) {
    if (
      options.expectedUpdatedAt !== undefined &&
      (await getPlaceBySlug(slug))
    ) {
      throw new PlansChangedError();
    }
    throw new Error("Lieu introuvable");
  }

  return updated as Place;
}

/** Les plans du lieu ont changé pendant qu'on préparait les nôtres. */
export class PlansChangedError extends Error {
  constructor() {
    super("Les plans de ce lieu viennent de changer");
  }
}

// ─── Import ──────────────────────────────────────────────────────────────────

export async function findPlaceBySource(
  name: PlaceSourceName,
  id: string,
): Promise<Place | null> {
  const place = await collection().findOne(
    { "source.name": name, "source.id": id },
    { projection: { _id: 0 } },
  );
  return place ?? null;
}

export type ImportPlaceOutcome = {
  action: "created" | "updated" | "skipped";
  place: Place;
};

/**
 * Crée le lieu qu'un import a trouvé, ou rafraîchit celui qu'un import
 * précédent avait créé sous la même provenance. À la mise à jour, le slug ne
 * bouge pas — c'est l'adresse de la fiche — et la description, les services,
 * l'image et les plans ne sont jamais écrasés : la source n'en sait rien, un
 * administrateur si.
 */
export async function upsertImportedPlace(
  input: PlaceInput,
  options: {
    update?: boolean;
    slugFallbacks?: string[];
    /**
     * Le slug déjà pris désigne ce lieu-ci, pas un homonyme : on le reprend au
     * lieu d'en créer un second.
     *
     * C'est vrai d'une table écrite à la main, où le slug est choisi pour
     * nommer un lieu précis ; ça ne l'est pas d'un dump, qui compte 262 noms
     * en double dont certains désignent réellement deux endroits — d'où le
     * repli en « -2 » qui reste la règle par défaut.
     *
     * Sans cette reprise, déclarer dans la table un lieu que le dump avait déjà
     * créé, ou qu'un administrateur avait saisi à la main, ne produisait rien :
     * `persist` reconnaît le slug pris par une autre provenance et passe son
     * tour. Pas de doublon, donc — mais une entrée qui n'écrit jamais, et une
     * table qui dit quelque chose sans effet.
     */
    adoptSlug?: boolean;
  } = {},
): Promise<ImportPlaceOutcome> {
  const source = input.source as Place["source"] | undefined;
  if (!source?.name || !source?.id) {
    throw new Error("Un lieu importé doit porter sa provenance");
  }

  /**
   * La reprise et la mise à jour écrivent la même chose : la fiche telle que
   * la source la décrit, mais jamais par-dessus le travail d'un humain —
   * description, image et services posés à la main survivent.
   */
  const applyOver = async (
    existing: Place,
    keep: Place["source"],
  ): Promise<Place> => {
    const normalized = normalizePlaceInput({ ...input, slug: existing.slug });
    return updatePlace(existing.slug, {
      ...input,
      slug: existing.slug,
      description: existing.description ?? normalized.description,
      imageUrl: existing.imageUrl ?? normalized.imageUrl,
      services: existing.services ?? normalized.services,
      // Ce que la communauté a ajouté, aucune source ne le connaît.
      soldItems: existing.soldItems,
      tip: existing.tip,
      source: keep,
    });
  };

  const existing = await findPlaceBySource(source.name, source.id);
  if (existing) {
    if (!options.update) return { action: "skipped", place: existing };
    // La provenance ne bouge pas : `importedAt` date la première venue.
    return {
      action: "updated",
      place: await applyOver(existing, existing.source),
    };
  }

  if (options.adoptSlug && input.slug) {
    const sameSlug = await getPlaceBySlug(toPlaceSlug(input.slug));
    if (sameSlug) {
      return {
        action: "updated",
        place: await applyOver(sameSlug, {
          ...source,
          importedAt: new Date().toISOString(),
        }),
      };
    }
  }

  const base = toPlaceSlug(
    text(input.slug, MAX_PLACE_NAME_LENGTH) || input.name,
  );
  const candidates = [
    base,
    ...(options.slugFallbacks ?? []).map((hint) =>
      toPlaceSlug(`${base} ${hint}`),
    ),
    ...[2, 3, 4, 5].map((suffix) => `${base}-${suffix}`),
  ];

  let lastError: unknown;
  for (const slug of candidates) {
    if (!slug) continue;
    try {
      const place = await createPlace({
        ...input,
        slug,
        source: { ...source, importedAt: new Date().toISOString() },
      });
      return { action: "created", place };
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      lastError = error;
    }
  }

  throw lastError ?? duplicateSlugError(base, input.name);
}
