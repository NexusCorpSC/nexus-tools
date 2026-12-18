/**
 * Publie les avant-postes extraits des fichiers du jeu, avec leurs plans.
 *
 *   npm run import:outposts -- <fichier.nexus.json> [options]
 *
 *   --dry-run        lit la base et dit ce qui changerait, sans rien écrire
 *   --offline        sans base ni blob storage : vérifie le fichier, mesure
 *                    les plans tels qu'ils seraient enregistrés
 *   --previews DIR   avec --offline : rend les aperçus PNG dans DIR
 *   --filter TEXTE   ne traite que les lieux dont le nom contient TEXTE
 *                    (ne supprime alors rien)
 *   --no-previews    n'envoie pas les aperçus (plus rapide, plans sans image)
 *   --match-existing rattache les plans aux lieux qui existent déjà sur le
 *                    même corps (même nom), au lieu d'en créer de nouveaux
 *   --keep-plans     un lieu du fichier sans `plans` garde les plans qu'il a
 *                    en base (export fait sans les dessiner) ; un lieu qui en
 *                    porte suit la règle habituelle
 *   --move-to-game-body
 *                    avec --match-existing : un lieu trouvé ailleurs dans le
 *                    système est rangé sous le corps que donne le jeu
 *
 * Le fichier vient de l'export hors ligne (`export_nexus.py`, sur le poste
 * qui lit le `Data.p4k`) : un corps, ses secteurs, ses groupes et ses
 * avant-postes, parents d'abord, chacun avec un identifiant stable tiré du jeu.
 * Ce ne sont que nos relevés : aucun fichier du jeu n'en fait partie.
 *
 * Les règles, décidées pour Nyx I :
 *   - Arborescence : corps › secteurs › groupes › avant-postes. Secteurs et
 *     groupes sont des lieux de type `region`.
 *   - Provenance `game-files` : relancer l'import met à jour les mêmes fiches.
 *     Le nom, le type et le parent suivent le jeu ; la description, l'image,
 *     les services et les astuces posés par quelqu'un restent.
 *   - Position : marquée `game-files`. Une position relevée par un joueur
 *     (sans cette marque) n'est jamais remplacée.
 *   - Plans : remplacés tant que personne ne les a retouchés, ce que dit
 *     l'empreinte `source.plansHash`. Un plan modifié à la main est gardé.
 *   - Un lieu importé que le jeu n'a plus est supprimé. Ce qu'il contenait et
 *     qui avait été créé à la main remonte à son parent.
 *
 * Avec --match-existing (Stanton, Pyro : leurs avant-postes sont déjà au
 * catalogue, venus des missions ou saisis à la main) :
 *   - Un avant-poste du fichier dont le nom (ou un alias) désigne un seul lieu
 *     du même corps est rattaché à ce lieu. Son nom, son type, son parent, sa
 *     description et sa provenance ne bougent pas ; il reçoit nos plans, à côté
 *     des siens, et notre position s'il n'en a pas. Le lien est noté dans
 *     `gameFiles` : le prochain import le retrouve sans rechercher le nom.
 *   - Nos plans y suivent la même règle : remplacés tant que personne n'y a
 *     touché, gardés sinon. Les plans que le lieu avait déjà restent.
 *   - Faute de lieu de ce nom sur le corps, on cherche dans tout le système
 *     (et parmi les lieux sans parent) : un catalogue a pu ranger le lieu sous
 *     le système ou sous un autre corps. Le lieu trouvé reçoit nos plans ; avec
 *     --move-to-game-body, il passe aussi sous le corps du jeu, sinon il reste
 *     où il est, sans notre position, et le rapport signale l'écart.
 *   - Un homonyme ambigu n'est ni rattaché ni créé : le rapport le signale.
 *   - Un avant-poste sans nom officiel (`named: false`) qui ne correspond à
 *     rien n'est pas créé : un nom de gabarit n'aide personne.
 *   - Un lieu rattaché que le fichier n'a plus perd nos plans (s'ils sont
 *     intacts) et le lien, jamais la fiche.
 *
 * Après un import qui a remplacé ou supprimé des plans, les anciens aperçus
 * restent dans le blob storage : `npm run clean:blobs -- --apply` les retire.
 *
 * Demande `MONGODB_URI` et `BLOB_READ_WRITE_TOKEN`, sauf avec --offline.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  DrawnPlacePlan,
  GameFilesLink,
  Place,
  PlacePlan,
  StoredPlacePlan,
} from "@/types/places";

// ─── Ligne de commande ────────────────────────────────────────────────────────

type Options = {
  file: string;
  dryRun: boolean;
  offline: boolean;
  previews?: string;
  filter?: string;
  uploadPreviews: boolean;
  matchExisting: boolean;
  moveToGameBody: boolean;
  keepPlans: boolean;
};

function parseArgs(argv: string[]): Options {
  const fail = (message: string): never => {
    console.error(message);
    console.error(
      "Usage : npm run import:outposts -- <fichier.nexus.json> [--dry-run] [--offline [--previews DIR]] [--filter TEXTE] [--no-previews] [--keep-plans] [--match-existing [--move-to-game-body]]",
    );
    process.exit(1);
  };

  let file: string | undefined;
  const options: Omit<Options, "file"> = {
    dryRun: false,
    offline: false,
    uploadPreviews: true,
    matchExisting: false,
    moveToGameBody: false,
    keepPlans: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i] ?? fail(`${arg} attend une valeur`);
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--offline") options.offline = true;
    else if (arg === "--previews") options.previews = next();
    else if (arg === "--filter") options.filter = next().toLowerCase();
    else if (arg === "--no-previews") options.uploadPreviews = false;
    else if (arg === "--match-existing") options.matchExisting = true;
    else if (arg === "--move-to-game-body") options.moveToGameBody = true;
    else if (arg === "--keep-plans") options.keepPlans = true;
    else if (arg.startsWith("--")) fail(`Option inconnue : ${arg}`);
    else if (!file) file = arg;
    else fail(`Argument en trop : ${arg}`);
  }
  if (!file) fail("Il manque le fichier à importer");
  if (options.moveToGameBody && !options.matchExisting) {
    fail("--move-to-game-body ne sert qu'avec --match-existing");
  }
  if (options.previews && !options.offline) {
    fail("--previews ne sert qu'avec --offline");
  }
  return { file: file as string, ...options };
}

// ─── Le fichier ───────────────────────────────────────────────────────────────

type ExportPlace = {
  id: string;
  name: string;
  type: "region" | "outpost";
  parent: string | null;
  kind?: string;
  template?: string;
  position?: { x: number; y: number; z: number };
  plans?: unknown[];
  /**
   * Le corps du lieu quand le fichier en couvre plusieurs (un système) : seul
   * un lieu sans parent le porte, ses enfants en héritent. Sinon `body`.
   */
  body?: string;
  /** Faux pour un avant-poste que le jeu ne nomme pas (nom de gabarit). */
  named?: boolean;
  /** D'autres noms sous lesquels le catalogue peut le connaître. */
  aliases?: string[];
};

type ExportFile = {
  format: number;
  build: string;
  body: string;
  places: ExportPlace[];
};

function readExport(raw: string): ExportFile {
  const data = JSON.parse(raw) as Partial<ExportFile>;
  if (data.format !== 1) {
    throw new Error(
      `Format ${data.format} inconnu : ce script lit le format 1`,
    );
  }
  if (!data.body || !data.build || !Array.isArray(data.places)) {
    throw new Error("Le fichier doit porter body, build et places");
  }

  const seen = new Set<string>();
  for (const place of data.places) {
    if (!place.id || !place.name) {
      throw new Error(
        `Lieu sans identifiant ou sans nom : ${JSON.stringify(place).slice(0, 120)}`,
      );
    }
    if (place.type !== "region" && place.type !== "outpost") {
      throw new Error(`${place.name} : type « ${place.type} » inattendu`);
    }
    if (seen.has(place.id))
      throw new Error(`Identifiant en double : ${place.id}`);
    // Parents d'abord : c'est ce qui permet de tout créer en une passe.
    if (place.parent !== null && !seen.has(place.parent)) {
      throw new Error(
        `${place.name} : son parent ${place.parent} n'apparaît pas avant lui`,
      );
    }
    if (place.body !== undefined && place.parent !== null) {
      throw new Error(
        `${place.name} : seul un lieu sans parent porte son corps`,
      );
    }
    seen.add(place.id);
  }
  return data as ExportFile;
}

/** Ce qu'une fiche dit d'elle-même tant que personne n'a écrit mieux. */
function describe(
  place: ExportPlace,
  byId: Map<string, ExportPlace>,
  bodyName: string,
  build: string,
): string {
  const chain: string[] = [];
  for (let id = place.parent; id; id = byId.get(id)?.parent ?? null) {
    const parent = byId.get(id);
    if (parent) chain.unshift(parent.name);
  }
  const where = [bodyName, ...chain].join(" › ");
  if (place.type === "region") {
    return place.kind === "cluster"
      ? `Groupe d'avant-postes de ${where}.`
      : `Secteur de ${where}.`;
  }
  return `Avant-poste de ${where}. Position et plan extraits des fichiers du jeu (${build}) : le plan montre l'agencement, pas ce qu'on trouve sur place.`;
}

// ─── Plans ────────────────────────────────────────────────────────────────────

function isOwned(plan: StoredPlacePlan): plan is PlacePlan {
  return !("sourceSlug" in plan);
}

/**
 * L'empreinte des plans possédés, aperçu exclu : l'aperçu change d'adresse à
 * chaque rendu sans que le relevé ait bougé.
 */
function plansHash(plans: StoredPlacePlan[]): string {
  const bare = plans
    .filter(isOwned)
    .map((plan) => ({ ...plan, preview: undefined }));
  return createHash("sha1")
    .update(JSON.stringify(bare))
    .digest("hex")
    .slice(0, 16);
}

/** Ce que le normaliseur a laissé tomber d'un plan, pour le rapport. */
function losses(raw: unknown, kept: DrawnPlacePlan): string[] {
  const plan = raw as Partial<DrawnPlacePlan>;
  const out: string[] = [];
  const levels = Array.isArray(plan.levels) ? plan.levels : [];
  if (levels.length > kept.levels.length) {
    out.push(`${levels.length - kept.levels.length} niveau(x)`);
  }
  levels.slice(0, kept.levels.length).forEach((level, index) => {
    const after = kept.levels[index];
    for (const key of ["rooms", "walls", "doors"] as const) {
      const before = Array.isArray(level[key]) ? level[key].length : 0;
      if (before > after[key].length) {
        out.push(`${after.name} : ${before - after[key].length} ${key}`);
      }
    }
  });
  const markers = Array.isArray(plan.markers) ? plan.markers.length : 0;
  if (markers > kept.markers.length) {
    out.push(`${markers - kept.markers.length} repère(s)`);
  }
  return out;
}

// ─── Rapport ──────────────────────────────────────────────────────────────────

type Report = {
  created: number;
  updated: number;
  plansWritten: number;
  plansKept: number;
  /** Avec --keep-plans : lieux du fichier sans plans, dont on n'a pas touché les plans. */
  plansLeft: number;
  positionsKept: number;
  deleted: number;
  failed: number;
  warnings: string[];
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function kb(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} Mo`
    : `${(bytes / 1024).toFixed(1)} Ko`;
}

// ─── Hors ligne ───────────────────────────────────────────────────────────────

async function runOffline(data: ExportFile, options: Options): Promise<number> {
  // `lib/places` charge le client Mongo, qui ne se connecte qu'à la première
  // requête : une adresse factice suffit pour se servir du normaliseur.
  process.env.MONGODB_URI ??= "mongodb://127.0.0.1:1/offline";
  const { normalizePlacePlan, normalizePlaceInput } =
    await import("@/lib/places");
  const preview = options.previews ? await import("@/lib/plan-preview") : null;
  if (options.previews) await mkdir(options.previews, { recursive: true });

  const sizes: number[] = [];
  let plans = 0;
  let truncated = 0;
  let failed = 0;
  const pngSizes: number[] = [];

  for (const place of data.places) {
    if (options.filter && !place.name.toLowerCase().includes(options.filter))
      continue;
    try {
      normalizePlaceInput({
        name: place.name,
        type: place.type,
        source: { name: "game-files", id: place.id },
        position: place.position
          ? { body: place.body ?? data.body, ...place.position }
          : undefined,
      });
    } catch (error) {
      failed += 1;
      console.error(`✗ ${place.name} : ${(error as Error).message}`);
      continue;
    }

    const stored: StoredPlacePlan[] = [];
    for (const raw of place.plans ?? []) {
      const plan = normalizePlacePlan(raw, "offline");
      if (!plan || plan.kind !== "drawn") {
        failed += 1;
        console.error(`✗ ${place.name} : un plan illisible`);
        continue;
      }
      plans += 1;
      const lost = losses(raw, plan);
      if (lost.length) {
        truncated += 1;
        console.warn(
          `! ${place.name} / ${plan.name} : tronqué (${lost.join(", ")})`,
        );
      }
      stored.push(plan);

      if (preview && options.previews) {
        const plate = await preview.renderPlatePng(
          plan,
          preview.previewOptions(plan, place.name),
        );
        const file = path.join(
          options.previews,
          `${place.id.replace(/[^a-z0-9-]+/gi, "_")}-${plan.id}.png`,
        );
        await writeFile(file, plate.png);
        pngSizes.push(plate.png.length);
      }
    }
    if (stored.length) sizes.push(Buffer.byteLength(JSON.stringify(stored)));
  }

  const total = sizes.reduce((sum, size) => sum + size, 0);
  console.log(
    `\n${data.places.length} lieu(x), ${plans} plan(s), ${truncated} tronqué(s), ${failed} erreur(s).`,
  );
  console.log(
    `Plans en base : ${kb(total)} au total, ${kb(median(sizes))} en médiane par lieu.`,
  );
  if (pngSizes.length) {
    const pngTotal = pngSizes.reduce((sum, size) => sum + size, 0);
    console.log(
      `Aperçus : ${pngSizes.length} PNG, ${kb(pngTotal)} au total, ${kb(median(pngSizes))} en médiane.`,
    );
  }
  return failed > 0 ? 2 : 0;
}

// ─── En ligne ─────────────────────────────────────────────────────────────────

/** Un nom tel qu'on le compare : sans casse, accents, espaces ni ponctuation. */
function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/** Les types qu'un avant-poste du fichier ne peut pas désigner. */
const NOT_AN_OUTPOST = ["star", "planet", "moon", "shop"];

async function runOnline(data: ExportFile, options: Options): Promise<number> {
  const { default: db } = await import("@/lib/db");
  const places = await import("@/lib/places");
  const { uploadPlanPreview } = await import("@/lib/plan-preview");
  const { MAX_PLACE_PLANS } = await import("@/types/places");
  const collection = db.db().collection<Place>("gameLocations");

  const report: Report = {
    created: 0,
    updated: 0,
    plansWritten: 0,
    plansKept: 0,
    plansLeft: 0,
    positionsKept: 0,
    deleted: 0,
    failed: 0,
    warnings: [],
  };
  // Ce que --match-existing ajoute au rapport.
  const attached: string[] = [];
  const createdNames: string[] = [];
  let linkedAgain = 0;
  let skippedUnnamed = 0;
  let unlinked = 0;
  const moved: string[] = [];

  try {
    const byId = new Map(data.places.map((place) => [place.id, place]));

    // Le corps de chaque lieu : celui qu'il porte, celui de son parent, ou
    // celui du fichier.
    const bodyOf = new Map<string, string>();
    for (const place of data.places) {
      bodyOf.set(
        place.id,
        place.parent ? bodyOf.get(place.parent)! : (place.body ?? data.body),
      );
    }
    const bodies = new Map<string, Place>();
    for (const slug of new Set([data.body, ...bodyOf.values()])) {
      const body = await places.getPlaceBySlug(slug);
      if (!body)
        throw new Error(`Le corps « ${slug} » n'existe pas dans le catalogue`);
      if (slug !== data.body && !body.ancestorSlugs?.includes(data.body)) {
        throw new Error(`« ${slug} » n'est pas sous « ${data.body} »`);
      }
      bodies.set(slug, body);
    }

    const slugById = new Map<string, string>();

    // Les lieux déjà importés de ce fichier, pour les retrouver sans requête
    // par lieu et pour savoir ce qui a disparu.
    const previous = await collection
      .find({ "source.name": "game-files", ancestorSlugs: data.body })
      .project<Place>({ _id: 0 })
      .toArray();
    const previousById = new Map(
      previous.map((place) => [place.source!.id, place]),
    );

    // Les lieux existants auxquels un import précédent a rattaché ses plans.
    const linked = await collection
      .find({ "gameFiles.id": { $exists: true }, ancestorSlugs: data.body })
      .project<Place>({ _id: 0 })
      .toArray();
    const linkedById = new Map(
      linked.map((place) => [place.gameFiles!.id, place]),
    );

    // Les lieux du catalogue qu'un avant-poste du fichier peut désigner, par
    // corps puis par nom.
    const candidates = new Map<string, Map<string, Place[]>>();
    const systemWide = new Map<string, Place[]>();
    if (options.matchExisting) {
      const found = await collection
        .find({
          bodySlug: { $in: [...bodies.keys()] },
          privacy: { $exists: false },
          "source.name": { $ne: "game-files" },
          type: { $nin: NOT_AN_OUTPOST as Place["type"][] },
        })
        .project<Place>({ _id: 0 })
        .toArray();
      for (const place of found) {
        const byName = candidates.get(place.bodySlug!) ?? new Map();
        const key = nameKey(place.name);
        byName.set(key, [...(byName.get(key) ?? []), place]);
        candidates.set(place.bodySlug!, byName);
      }

      // Le reste du système, et les lieux sans parent : là où un catalogue a
      // pu ranger un avant-poste faute de connaître son corps.
      const elsewhere = await collection
        .find({
          $or: [
            { ancestorSlugs: data.body },
            // `null` couvre aussi le champ absent.
            { parentSlug: { $in: [null as unknown as string, ""] } },
          ],
          bodySlug: { $nin: [...bodies.keys()] },
          privacy: { $exists: false },
          "source.name": { $ne: "game-files" },
          type: { $nin: NOT_AN_OUTPOST as Place["type"][] },
          slug: { $ne: data.body },
        })
        .project<Place>({ _id: 0 })
        .toArray();
      for (const place of found.concat(elsewhere)) {
        const key = nameKey(place.name);
        systemWide.set(key, [...(systemWide.get(key) ?? []), place]);
      }
    }
    // Un lieu du catalogue ne reçoit les plans que d'un seul avant-poste.
    const claimed = new Set(linked.map((place) => place.slug));

    /** Le lieu du catalogue que désigne `place`, ou pourquoi il n'y en a pas. */
    function match(place: ExportPlace): Place | string | null {
      const lookup = (byName: Map<string, Place[]> | undefined) => {
        const hits = new Map<string, Place>();
        for (const name of [place.name, ...(place.aliases ?? [])]) {
          for (const hit of byName?.get(nameKey(name)) ?? []) {
            hits.set(hit.slug, hit);
          }
        }
        return hits;
      };
      let hits = lookup(candidates.get(bodyOf.get(place.id)!));
      // Rien sur le corps : peut-être ailleurs dans le système.
      if (hits.size === 0) hits = lookup(systemWide);
      if (hits.size === 0) return null;
      if (hits.size > 1) {
        return `plusieurs lieux portent ce nom (${[...hits.keys()].join(", ")})`;
      }
      const [hit] = hits.values();
      if (claimed.has(hit.slug)) {
        return `${hit.slug} a déjà reçu les plans d'un autre avant-poste`;
      }
      return hit;
    }

    for (const place of data.places) {
      const wanted =
        !options.filter || place.name.toLowerCase().includes(options.filter);
      const existing = previousById.get(place.id);
      const link = existing ? undefined : linkedById.get(place.id);
      const bodySlug = bodyOf.get(place.id)!;
      const body = bodies.get(bodySlug)!;
      if (!wanted) {
        // Hors filtre : on ne le touche pas, mais ses enfants doivent savoir
        // où se ranger.
        const known = existing ?? link;
        if (known) slugById.set(place.id, known.slug);
        continue;
      }

      let target = link;
      if (!existing && !target && options.matchExisting) {
        const found = match(place);
        if (typeof found === "string") {
          // Un homonyme existe : créer une fiche ferait un doublon de plus.
          report.warnings.push(`${place.name} : pas rattaché, ${found}`);
          continue;
        }
        if (found) target = found;
      }

      if (target) {
        claimed.add(target.slug);
        slugById.set(place.id, target.slug);
        if (link) linkedAgain += 1;
        else attached.push(`${place.name} → ${target.slug}`);
        try {
          await attach(place, target, bodySlug);
        } catch (error) {
          report.failed += 1;
          console.error(`✗ ${place.name} : ${(error as Error).message}`);
        }
        continue;
      }

      if (options.matchExisting && place.named === false && !existing) {
        skippedUnnamed += 1;
        continue;
      }

      const parentSlug = place.parent ? slugById.get(place.parent) : bodySlug;
      if (!parentSlug) {
        report.failed += 1;
        console.error(`✗ ${place.name} : parent ${place.parent} introuvable`);
        continue;
      }

      // Une position relevée en jeu par un joueur vaut mieux que la nôtre.
      const keepPosition =
        existing?.position && existing.position.source !== "game-files";
      if (keepPosition) report.positionsKept += 1;
      const position =
        place.position && !keepPosition
          ? { body: bodySlug, ...place.position }
          : undefined;

      if (!existing && options.matchExisting) createdNames.push(place.name);

      if (options.dryRun) {
        if (existing) report.updated += 1;
        else report.created += 1;
        slugById.set(
          place.id,
          existing?.slug ??
            places.normalizePlaceInput({ name: place.name, type: place.type })
              .slug,
        );
        const owned = (existing?.plans ?? []).filter(isOwned);
        if (leavesPlans(place)) {
          report.plansLeft += 1;
        } else if (
          !existing ||
          owned.length === 0 ||
          plansHash(existing.plans ?? []) === existing.source?.plansHash
        ) {
          report.plansWritten += place.plans?.length ?? 0;
        } else {
          report.plansKept += 1;
        }
        continue;
      }

      try {
        const { action, place: saved } = await places.upsertImportedPlace(
          {
            name: place.name,
            type: place.type,
            parentSlug,
            description: describe(place, byId, body.name, data.build),
            source: { name: "game-files", id: place.id },
            ...(position ? { position } : {}),
          },
          { update: true, slugFallbacks: [body.slug] },
        );
        slugById.set(place.id, saved.slug);
        if (action === "created") report.created += 1;
        else report.updated += 1;

        if (position) {
          // `normalizePlacePosition` ne garde pas la marque : on la pose ici,
          // comme `import:star-map`.
          await collection.updateOne(
            { slug: saved.slug },
            { $set: { "position.source": "game-files" } },
          );
        }

        await writePlans(place, saved);
      } catch (error) {
        report.failed += 1;
        console.error(`✗ ${place.name} : ${(error as Error).message}`);
      }
    }

    /** Les plans du fichier, normalisés et avec leur aperçu. */
    async function buildPlans(
      place: ExportPlace,
      slug: string,
      name: string,
      idPrefix = "",
    ): Promise<PlacePlan[]> {
      const out: PlacePlan[] = [];
      for (const raw of place.plans ?? []) {
        // Sur un lieu qui a déjà ses plans, les nôtres portent une marque
        // pour ne jamais prendre l'identifiant d'un plan dessiné à la main.
        const rawId = String(
          (raw as { id?: unknown } | null)?.id ?? out.length,
        );
        const prefixed =
          idPrefix &&
          raw &&
          typeof raw === "object" &&
          !rawId.startsWith(idPrefix)
            ? { ...(raw as object), id: `${idPrefix}${rawId}` }
            : raw;
        const plan = places.normalizePlacePlan(prefixed, slug);
        if (!plan || plan.kind !== "drawn") {
          report.warnings.push(`${place.name} : un plan illisible, ignoré`);
          continue;
        }
        const lost = losses(raw, plan);
        if (lost.length)
          report.warnings.push(
            `${place.name} / ${plan.name} : tronqué (${lost.join(", ")})`,
          );
        if (options.uploadPreviews) {
          try {
            const preview = await uploadPlanPreview(plan, slug, name);
            if (preview) plan.preview = preview;
          } catch (error) {
            // Comme dans l'éditeur : un rendu raté coûte l'aperçu, pas le relevé.
            report.warnings.push(
              `${place.name} / ${plan.name} : aperçu non rendu (${(error as Error).message})`,
            );
          }
        }
        out.push(plan);
      }
      return out;
    }

    /** Avec --keep-plans, un lieu exporté sans plans garde ceux de la base. */
    function leavesPlans(place: ExportPlace): boolean {
      return options.keepPlans && place.plans === undefined;
    }

    async function writePlans(place: ExportPlace, saved: Place) {
      if (leavesPlans(place)) {
        report.plansLeft += 1;
        return;
      }
      const current = saved.plans ?? [];
      const untouched =
        current.filter(isOwned).length === 0 ||
        plansHash(current) === saved.source?.plansHash;
      if (!untouched) {
        report.plansKept += 1;
        return;
      }

      const next: StoredPlacePlan[] = await buildPlans(
        place,
        saved.slug,
        saved.name,
      );
      // Les emprunts qu'on aurait posés à la main restent.
      next.push(...current.filter((plan) => !isOwned(plan)));

      if (next.length === 0 && current.length === 0) return;
      const updated = await places.savePlacePlans(saved.slug, next);
      await collection.updateOne(
        { slug: saved.slug },
        { $set: { "source.plansHash": plansHash(updated.plans ?? []) } },
      );
      report.plansWritten += next.filter(isOwned).length;
    }

    /** Les plans d'un lieu qui viennent de l'import, d'après son lien. */
    function oursIn(target: Place): PlacePlan[] {
      const ids = new Set(target.gameFiles?.planIds ?? []);
      return (target.plans ?? []).filter(
        (plan): plan is PlacePlan => isOwned(plan) && ids.has(plan.id),
      );
    }

    /** Nos plans, et notre position faute de mieux, sur un lieu existant. */
    async function attach(place: ExportPlace, target: Place, bodySlug: string) {
      // Rangé ailleurs que là où le jeu le place : sous le système, sous un
      // autre corps, ou sans parent.
      const misplaced = target.bodySlug !== bodySlug;
      const move = misplaced && options.moveToGameBody;
      if (misplaced) {
        const parent = target.bodySlug ?? target.parentSlug;
        const where = parent ? `sur ${parent}` : "sans parent";
        if (move)
          moved.push(
            `${target.slug} : ${parent ?? "sans parent"} → ${bodySlug}`,
          );
        else
          report.warnings.push(
            `${place.name} : ${where} dans Nexus, sur ${bodySlug} dans le jeu (--move-to-game-body pour le ranger)`,
          );
      }
      // Notre position est relative au corps du jeu : sans cette fiche à sa
      // place, elle serait fausse.
      const setPosition =
        place.position &&
        (!misplaced || move) &&
        (!target.position || target.position.source === "game-files");
      if (target.position && !setPosition) report.positionsKept += 1;

      const ours = oursIn(target);
      const untouched =
        ours.length === 0 || plansHash(ours) === target.gameFiles?.plansHash;

      if (options.dryRun) {
        if (leavesPlans(place)) report.plansLeft += 1;
        else if (untouched) report.plansWritten += place.plans?.length ?? 0;
        else report.plansKept += 1;
        return;
      }

      if (move) {
        // Les champs dérivés (corps, chemin, ancêtres) suivent au recalcul de
        // fin d'import.
        await collection.updateOne(
          { slug: target.slug },
          { $set: { parentSlug: bodySlug } },
        );
      }
      if (setPosition) {
        await collection.updateOne(
          { slug: target.slug },
          {
            $set: {
              position: {
                body: bodySlug,
                ...place.position!,
                source: "game-files",
              },
            },
          },
        );
      }
      if (leavesPlans(place)) {
        report.plansLeft += 1;
        return;
      }
      if (!untouched) {
        report.plansKept += 1;
        return;
      }

      const others = (target.plans ?? []).filter(
        (plan) => !ours.includes(plan as PlacePlan),
      );
      let fresh = await buildPlans(place, target.slug, target.name, "gf-");
      const room = Math.max(0, MAX_PLACE_PLANS - others.length);
      if (fresh.length > room) {
        report.warnings.push(
          `${place.name} : ${fresh.length - room} plan(s) sans place (${others.length} plan(s) déjà sur ${target.slug})`,
        );
        fresh = fresh.slice(0, room);
      }
      const updated = await places.savePlacePlans(target.slug, [
        ...others,
        ...fresh,
      ]);
      const freshIds = new Set(fresh.map((plan) => plan.id));
      const saved = (updated.plans ?? []).filter(
        (plan): plan is PlacePlan => isOwned(plan) && freshIds.has(plan.id),
      );
      const gameFiles: GameFilesLink = {
        id: place.id,
        build: data.build,
        planIds: saved.map((plan) => plan.id),
        plansHash: plansHash(saved),
      };
      await collection.updateOne(
        { slug: target.slug },
        { $set: { gameFiles } },
      );
      report.plansWritten += saved.length;
    }

    // Ce que le jeu n'a plus. Seulement sur un import complet : avec un
    // filtre, l'absence d'un lieu ne dit rien.
    if (!options.filter) {
      const gone = previous
        .filter((place) => !byId.has(place.source!.id))
        // Les plus profonds d'abord : un parent n'est vide qu'après ses enfants.
        .sort(
          (a, b) =>
            (b.ancestorSlugs?.length ?? 0) - (a.ancestorSlugs?.length ?? 0),
        );

      for (const place of gone) {
        if (options.dryRun) {
          report.deleted += 1;
          continue;
        }
        try {
          // Ce qu'un joueur ou un administrateur y avait rangé remonte d'un cran.
          const adopted = await collection.updateMany(
            {
              parentSlug: place.slug,
              privacy: { $exists: false },
              "source.name": { $ne: "game-files" },
            },
            { $set: { parentSlug: place.parentSlug } },
          );
          if (adopted.modifiedCount > 0) {
            report.warnings.push(
              `${place.name} : ${adopted.modifiedCount} lieu(x) créé(s) à la main remonté(s) dans ${place.parentSlug}`,
            );
          }
          if (await places.deletePlace(place.slug)) report.deleted += 1;
        } catch (error) {
          report.failed += 1;
          console.error(
            `✗ suppression de ${place.name} : ${(error as Error).message}`,
          );
        }
      }

      // Un lieu rattaché que le fichier n'a plus garde sa fiche ; il perd nos
      // plans s'ils sont intacts, et le lien.
      for (const target of linked) {
        if (byId.has(target.gameFiles!.id)) continue;
        unlinked += 1;
        if (options.dryRun) continue;
        try {
          const ours = oursIn(target);
          if (ours.length && plansHash(ours) === target.gameFiles!.plansHash) {
            await places.savePlacePlans(
              target.slug,
              (target.plans ?? []).filter(
                (plan) => !ours.includes(plan as PlacePlan),
              ),
            );
          }
          await collection.updateOne(
            { slug: target.slug },
            {
              $unset: {
                gameFiles: "",
                // Notre position partirait avec le lieu du jeu ; un relevé reste.
                ...(target.position?.source === "game-files"
                  ? { position: "" }
                  : {}),
              },
            },
          );
        } catch (error) {
          report.failed += 1;
          console.error(
            `✗ détachement de ${target.name} : ${(error as Error).message}`,
          );
        }
      }
    }

    for (const warning of report.warnings) console.warn(`! ${warning}`);
    if (options.matchExisting) {
      console.log(`\nRattachés à un lieu existant (${attached.length}) :`);
      for (const line of attached) console.log(`  ${line}`);
      console.log(`Nouvelles fiches (${createdNames.length}) :`);
      for (const name of createdNames) console.log(`  ${name}`);
      if (moved.length) {
        console.log(`Rangés sous le corps du jeu (${moved.length}) :`);
        for (const line of moved) console.log(`  ${line}`);
      }
      console.log(
        `Déjà rattachés : ${linkedAgain}. Sans nom officiel ni correspondance, pas créés : ${skippedUnnamed}. Détachés : ${unlinked}.`,
      );
    }
    console.log(
      `\n${options.dryRun ? "Essai à blanc, rien écrit. " : ""}${report.created} créé(s), ${report.updated + attached.length + linkedAgain} mis à jour, ${report.deleted} supprimé(s), ${report.failed} en erreur.`,
    );
    console.log(
      `Plans : ${report.plansWritten} écrit(s), ${report.plansKept} lieu(x) aux plans retouchés à la main gardés${options.keepPlans ? `, ${report.plansLeft} lieu(x) laissés avec leurs plans (--keep-plans)` : ""}. Positions de joueurs gardées : ${report.positionsKept}.`,
    );

    if (!options.dryRun) {
      const changed = await places.recomputeAllPlaces();
      console.log(`Champs dérivés recalculés : ${changed} lieu(x) mis à jour.`);
      if (report.deleted > 0 || report.updated > 0 || attached.length > 0) {
        console.log(
          "Les anciens aperçus restent dans le blob storage : npm run clean:blobs -- --apply",
        );
      }
    }
  } finally {
    await db.close();
  }
  return report.failed > 0 ? 2 : 0;
}

// ─── Entrée ───────────────────────────────────────────────────────────────────

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const data = readExport(await readFile(options.file, "utf8"));
  console.log(
    `${path.basename(options.file)} : ${data.places.length} lieu(x) de ${data.body}, build ${data.build}.`,
  );
  process.exitCode = options.offline
    ? await runOffline(data, options)
    : await runOnline(data, options);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
