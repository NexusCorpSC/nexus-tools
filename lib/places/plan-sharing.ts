/** Les plans prêtés d'un lieu à l'autre. */
import "server-only";
import type { AnyBulkWriteOperation } from "mongodb";
import {
  MAX_PLACE_PLANS,
  MIN_PLACE_GROUP_SIZE,
  type Place,
  type PlaceGroup,
  type PlaceGroupMember,
  type PlacePlan,
  type PlacePlanRef,
  type PlaceType,
  type StoredPlacePlan,
  isPlacePlanRef,
  placeGroupKey,
} from "@/types/places";
import {
  PUBLIC_PLACES,
  type PlaceDbModel,
  collection,
} from "@/lib/places/store";
import { getPlaceBySlug } from "@/lib/places/read";
import { savePlacePlans } from "@/lib/places/write";

// ─── Partage de plans ─────────────────────────────────────────────────────────

/**
 * Ce que les écrans de partage ramènent d'un plan : de quoi le nommer, et de
 * quoi le distinguer d'un emprunt. Ni image ni repères — une liste de choix
 * n'en a pas l'usage, et douze plans à cent vingt repères par lieu pèsent.
 *
 * Le type le dit plutôt que de promettre un `PlacePlan` entier dont la moitié
 * des champs serait absente : c'est ce qui empêchera quelqu'un d'y lire
 * `imageUrl` un jour, et de ne le découvrir qu'à l'exécution.
 */
type OwnedPlanDigest = Pick<PlacePlan, "id" | "name">;
type PlanDigest = OwnedPlanDigest | PlacePlanRef;

/**
 * Les familles de lieux qui se ressemblent assez pour partager un plan : les
 * dix Farro Data Center, les six avant-postes abandonnés de Pyro, les Lazarus
 * Complex. Le rapprochement se fait sur le nom, faute de mieux — le dump ne dit
 * nulle part que deux lieux sortent du même moule.
 *
 * Les corps célestes sont écartés : « Pyro I », « Pyro IV » et « Pyro V »
 * forment un groupe parfait pour l'algorithme et parfaitement inutile pour le
 * produit — une planète ne se relève pas au plan.
 *
 * Rien n'est décidé ici : l'écran propose, un humain rapproche.
 */
export async function listPlaceGroups(): Promise<PlaceGroup[]> {
  const places = await collection()
    .find({ type: { $nin: ["star", "planet", "moon"] }, ...PUBLIC_PLACES })
    .project<{
      slug: string;
      name: string;
      type: PlaceType;
      systemName?: string;
      parentName?: string;
      plans?: PlanDigest[];
    }>({
      _id: 0,
      slug: 1,
      name: 1,
      type: 1,
      systemName: 1,
      parentName: 1,
      // Voir `PlanDigest` : l'écran n'affiche que des noms, et `sourcePlanId`
      // est ce qui permet encore de distinguer un emprunt d'un plan possédé.
      "plans.id": 1,
      "plans.name": 1,
      "plans.sourceSlug": 1,
      "plans.sourcePlanId": 1,
    })
    .sort({ name: 1 })
    .toArray();

  const byKey = new Map<string, PlaceGroupMember[]>();
  for (const place of places) {
    const key = placeGroupKey(place.name);
    if (!key) continue;

    const plans = place.plans ?? [];
    const member: PlaceGroupMember = {
      slug: place.slug,
      name: place.name,
      type: place.type,
      systemName: place.systemName,
      parentName: place.parentName,
      ownPlans: plans
        .filter((plan): plan is OwnedPlanDigest => !isPlacePlanRef(plan))
        .map((plan) => ({ id: plan.id, name: plan.name })),
      borrowed: plans.filter(isPlacePlanRef).map((ref) => ({
        id: ref.id,
        sourceSlug: ref.sourceSlug,
        sourcePlanId: ref.sourcePlanId,
      })),
    };
    byKey.set(key, [...(byKey.get(key) ?? []), member]);
  }

  const groups = [...byKey.entries()]
    .filter(([, members]) => members.length >= MIN_PLACE_GROUP_SIZE)
    .map(([key, members]) => ({ key, members }));

  // Le nom des sources empruntées, pour que l'écran dise « emprunté à X » sans
  // que chaque ligne ait à repartir en base.
  const sourceSlugs = new Set(
    groups.flatMap((group) =>
      group.members.flatMap((member) =>
        member.borrowed.map((ref) => ref.sourceSlug),
      ),
    ),
  );
  if (sourceSlugs.size > 0) {
    const sources = await collection()
      .find({ slug: { $in: [...sourceSlugs] }, ...PUBLIC_PLACES })
      .project<{ slug: string; name: string }>({ _id: 0, slug: 1, name: 1 })
      .toArray();
    const names = new Map(sources.map((source) => [source.slug, source.name]));
    for (const group of groups) {
      for (const member of group.members) {
        for (const ref of member.borrowed) {
          ref.sourceName = names.get(ref.sourceSlug);
        }
      }
    }
  }

  // Les grandes familles d'abord : c'est là que le partage fait gagner le plus.
  return groups.sort(
    (a, b) => b.members.length - a.members.length || a.key.localeCompare(b.key),
  );
}

/**
 * `linked` porte les slugs, pas un compte : l'appelant s'en sert pour ne
 * revalider que les pages réellement changées, et le compte s'en déduit.
 */
/** Un lieu qui possède au moins un plan, donc capable d'en prêter un. */
export type LendablePlace = {
  slug: string;
  name: string;
  systemName?: string;
  plans: { id: string; name: string }[];
};

/**
 * Tous les plans que le catalogue peut prêter, groupes confondus.
 *
 * L'écran de liaison proposait d'abord les seuls plans du groupe courant, pour
 * ne pas noyer le cas courant. Mais deux familles voisines ne partagent pas
 * forcément un nom : « Lazarus Complex Tithonus » n'a aucun plan à lui, alors
 * que « Lazarus Complex Phoenix » en a un, et rien ne les rapproche
 * automatiquement — ce sont deux sites. Le groupe se retrouvait bloqué sans
 * recours. On expose donc tout, en laissant l'écran mettre le groupe en tête.
 */
export async function listLendablePlans(): Promise<LendablePlace[]> {
  const places = await collection()
    .find({ "plans.0": { $exists: true }, ...PUBLIC_PLACES })
    // On ne ramène pas les repères : douze plans à cent vingt repères par lieu
    // pèsent lourd pour une liste de choix. `plans.sourcePlanId` est projeté
    // bien qu'il ne soit jamais lu ici — sans lui `isPlacePlanRef` cesserait de
    // reconnaître un emprunt, et les plans empruntés seraient proposés au prêt.
    .project<{
      slug: string;
      name: string;
      systemName?: string;
      plans?: PlanDigest[];
    }>({
      _id: 0,
      slug: 1,
      name: 1,
      systemName: 1,
      "plans.id": 1,
      "plans.name": 1,
      "plans.sourceSlug": 1,
      "plans.sourcePlanId": 1,
    })
    .sort({ name: 1 })
    .toArray();

  return places
    .map((place) => ({
      slug: place.slug,
      name: place.name,
      systemName: place.systemName,
      // Un emprunt ne se prête pas : seuls les plans possédés sont prêtables,
      // ce qui interdit les chaînes dès la liste des choix.
      plans: (place.plans ?? [])
        .filter((plan): plan is OwnedPlanDigest => !isPlacePlanRef(plan))
        .map((plan) => ({ id: plan.id, name: plan.name })),
    }))
    .filter((place) => place.plans.length > 0);
}

export type SharePlanReport = { linked: string[]; skipped: string[] };

/**
 * Fait afficher un plan par plusieurs lieux d'un coup. C'est l'opération que
 * l'écran de liaison déclenche, et la seule qui écrive des emprunts en masse.
 *
 * Idempotente : un lieu qui emprunte déjà ce plan est laissé tel quel plutôt
 * que d'en accumuler deux exemplaires. Les refus sont nommés un par un — un
 * rapport qui dit « 7 liés » sans dire lesquels manquent ne sert à rien.
 */
export async function sharePlanToPlaces(
  sourceSlug: string,
  sourcePlanId: string,
  targetSlugs: string[],
): Promise<SharePlanReport> {
  const source = await getPlaceBySlug(sourceSlug);
  if (!source) throw new Error("Lieu source introuvable");

  const owned = (source.plans ?? []).some(
    (plan) => !isPlacePlanRef(plan) && plan.id === sourcePlanId,
  );
  if (!owned) {
    throw new Error(
      `« ${source.name} » ne possède pas ce plan : on ne peut pas emprunter un emprunt`,
    );
  }

  const wanted = [...new Set(targetSlugs)].filter(
    (slug) => slug !== sourceSlug,
  );
  if (wanted.length === 0) return { linked: [], skipped: [] };

  const targets = await collection()
    .find({ slug: { $in: wanted }, ...PUBLIC_PLACES })
    .project<{ slug: string; name: string; plans?: StoredPlacePlan[] }>({
      _id: 0,
      slug: 1,
      name: 1,
      plans: 1,
    })
    .toArray();

  const { nanoid } = await import("nanoid");
  const report: SharePlanReport = { linked: [], skipped: [] };
  const writes: AnyBulkWriteOperation<PlaceDbModel>[] = [];

  for (const target of targets) {
    const plans = target.plans ?? [];
    const already = plans.some(
      (plan) =>
        isPlacePlanRef(plan) &&
        plan.sourceSlug === sourceSlug &&
        plan.sourcePlanId === sourcePlanId,
    );
    if (already) {
      report.skipped.push(`${target.name} (emprunte déjà ce plan)`);
      continue;
    }
    if (plans.length >= MAX_PLACE_PLANS) {
      report.skipped.push(`${target.name} (déjà ${MAX_PLACE_PLANS} plans)`);
      continue;
    }

    writes.push({
      updateOne: {
        filter: { slug: target.slug },
        update: {
          $push: {
            plans: { id: nanoid(), sourceSlug, sourcePlanId },
          },
          $inc: { planCount: 1 },
          $set: { updatedAt: new Date().toISOString() },
        },
      },
    });
    report.linked.push(target.slug);
  }

  const missing = wanted.filter(
    (slug) => !targets.some((target) => target.slug === slug),
  );
  for (const slug of missing) report.skipped.push(`${slug} (introuvable)`);

  if (writes.length > 0) await collection().bulkWrite(writes);
  return report;
}

/**
 * Retire un emprunt. Le lieu cesse simplement d'afficher le plan du voisin ;
 * la source n'est pas touchée.
 */
export async function removeBorrowedPlan(
  slug: string,
  planId: string,
): Promise<Place> {
  const place = await getPlaceBySlug(slug);
  if (!place) throw new Error("Lieu introuvable");

  const plans = (place.plans ?? []).filter(
    (plan) => !(isPlacePlanRef(plan) && plan.id === planId),
  );
  return savePlacePlans(slug, plans);
}
