/** La saisie d'un lieu et de ses plans, contrôlée et bornée. */
import "server-only";
import { type PlanGlyph, isPlanGlyph } from "@/lib/plan-symbols";
import { toItemSlug } from "@/types/items";
import {
  type DrawnPlacePlan,
  type ImagePlacePlan,
  MAX_LEVEL_DOORS,
  MAX_LEVEL_LABELS,
  MAX_LEVEL_MEASURES,
  MAX_LEVEL_ROOMS,
  MAX_LEVEL_WALLS,
  MAX_PLACE_MARKERS,
  MAX_PLACE_NAME_LENGTH,
  MAX_PLACE_PLANS,
  MAX_PLACE_TEXT_LENGTH,
  MAX_PLACE_TIP_LENGTH,
  MAX_PLAN_EXTENT_CM,
  MAX_PLAN_LEVELS,
  MAX_ROOM_POINTS,
  MAX_SOLD_ITEMS,
  type Place,
  type PlacePlanMarker,
  type PlacePlanRef,
  type PlacePosition,
  type PlaceService,
  type PlaceType,
  type PlanDoor,
  type PlanLabel,
  type PlanLevel,
  type PlanMeasure,
  type PlanPreview,
  type PlanRoom,
  type PlanUnderlay,
  type PlanWall,
  type StoredPlacePlan,
  isDoorKind,
  isPlacePlanRef,
  isPlaceService,
  isPlaceType,
  isRoomFill,
  isRoomKind,
  toPlaceSlug,
} from "@/types/places";
import {
  optionalText,
  optionalUrl,
  text,
  withoutUndefined,
} from "@/lib/places/store";

function normalizeServices(value: unknown): PlaceService[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const services = Array.from(
    new Set(
      value
        .map((entry) => text(entry, 40))
        .filter((entry): entry is PlaceService => isPlaceService(entry)),
    ),
  );
  return services.length > 0 ? services : undefined;
}

/** Ce que vend un magasin : des slugs d'objets, sans doublon. */
function normalizeSoldItems(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const slugs = Array.from(
    new Set(
      value
        .map((entry) => toItemSlug(text(entry, MAX_PLACE_NAME_LENGTH)))
        .filter(Boolean),
    ),
  ).slice(0, MAX_SOLD_ITEMS);
  return slugs.length > 0 ? slugs : undefined;
}

// ─── Saisie ──────────────────────────────────────────────────────────────────

export type PlaceInput = {
  name: string;
  slug?: string;
  type: string;
  description?: string;
  imageUrl?: string;
  services?: unknown;
  shopCategory?: string;
  soldItems?: unknown;
  tip?: string;
  parentSlug?: string | null;
  source?: unknown;
  /**
   * Absent de l'entrée : la position du lieu ne change pas. Un formulaire qui
   * ne la montre pas ne doit pas l'effacer (voir `updatePlace`).
   */
  position?: unknown;
};

/** Ce qu'un formulaire ou un import écrit. Les champs dérivés n'en sont pas. */
export type NormalizedPlace = {
  slug: string;
  name: string;
  type: PlaceType;
  description?: string;
  imageUrl?: string;
  services?: PlaceService[];
  shopCategory?: string;
  soldItems?: string[];
  tip?: string;
  parentSlug?: string;
  source?: Place["source"];
  position?: PlacePosition;
};

/**
 * Bien au-delà du plus grand système connu (quelques dizaines de millions de
 * kilomètres) : ce qui dépasse n'est pas un relevé, c'est une faute de frappe.
 */
const MAX_POSITION_METERS = 1e13;

/** Une position de lieu, ou rien. Lève sur une position à moitié lisible. */
export function normalizePlacePosition(
  value: unknown,
): PlacePosition | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const raw = value as Partial<Record<keyof PlacePosition, unknown>>;
  const coordinates = [raw.x, raw.y, raw.z].map((coordinate) =>
    typeof coordinate === "string" ? Number(coordinate) : coordinate,
  );
  if (
    !coordinates.every(
      (coordinate): coordinate is number =>
        typeof coordinate === "number" &&
        Number.isFinite(coordinate) &&
        Math.abs(coordinate) <= MAX_POSITION_METERS,
    )
  ) {
    throw new Error("Coordonnées du lieu invalides");
  }
  // Le centimètre ne veut rien dire pour un relevé fait à la main ou presque :
  // arrondir au mètre garde l'avant/après lisible.
  const [x, y, z] = coordinates.map((coordinate) => Math.round(coordinate));
  const body = raw.body
    ? toPlaceSlug(text(raw.body, MAX_PLACE_NAME_LENGTH))
    : undefined;
  return withoutUndefined({ body: body || undefined, x, y, z });
}

export function normalizePlaceInput(input: PlaceInput): NormalizedPlace {
  const name = text(input.name, MAX_PLACE_NAME_LENGTH);
  if (!name) throw new Error("Le nom du lieu est obligatoire");

  const type = text(input.type, 40);
  if (!isPlaceType(type)) throw new Error("Type de lieu invalide");

  const slug = toPlaceSlug(text(input.slug, MAX_PLACE_NAME_LENGTH) || name);
  if (!slug) throw new Error("Le slug est obligatoire");

  const source = input.source as Place["source"] | undefined;

  return {
    slug,
    name,
    type,
    description: optionalText(input.description),
    imageUrl: optionalUrl(input.imageUrl),
    services: normalizeServices(input.services),
    // Une catégorie ne veut rien dire ailleurs que sur un magasin, et la
    // laisser traîner sur un quartier ferait un filtre sale plus tard.
    shopCategory:
      type === "shop"
        ? optionalText(input.shopCategory, MAX_PLACE_NAME_LENGTH)
        : undefined,
    soldItems:
      type === "shop" ? normalizeSoldItems(input.soldItems) : undefined,
    tip: optionalText(input.tip, MAX_PLACE_TIP_LENGTH),
    parentSlug: input.parentSlug
      ? toPlaceSlug(text(input.parentSlug, MAX_PLACE_NAME_LENGTH))
      : undefined,
    source: source?.name && source?.id ? source : undefined,
    position: normalizePlacePosition(input.position),
  };
}

/**
 * Borne les repères d'un plan. Un repère sans service ni cible ne veut rien
 * dire : il disparaît plutôt que de rester posé sans rien ouvrir.
 */
function normalizeMarkers(value: unknown): PlacePlanMarker[] {
  return (Array.isArray(value) ? value : [])
    .slice(0, MAX_PLACE_MARKERS)
    .map((rawMarker) => {
      const marker = rawMarker as Partial<PlacePlanMarker>;
      const service = text(marker.service, 40);
      const glyph = text(marker.glyph, 40);
      const targetSlug = marker.targetSlug
        ? toPlaceSlug(text(marker.targetSlug, MAX_PLACE_NAME_LENGTH))
        : "";
      if (!marker.id) return null;
      // Un repère doit désigner quelque chose : un lieu, un service, ou — c'est
      // le cas neuf — un simple symbole, pour ce qui n'est ni l'un ni l'autre.
      if (!targetSlug && !isPlaceService(service) && !isPlanGlyph(glyph)) {
        return null;
      }

      return withoutUndefined({
        id: text(marker.id, 40),
        x: clampFraction(marker.x),
        y: clampFraction(marker.y),
        levelId: optionalText(marker.levelId, 40),
        /*
         * Une cible l'emporte sur un service, qui l'emporte sur un symbole :
         * une seule des trois natures survit, dans cet ordre.
         *
         * Chaque champ est gardé par son propre validateur, et pas seulement
         * par l'ordre. Tant que la garde ci-dessus exigeait un service valide
         * faute de cible, la conversion allait de soi ; depuis qu'un symbole
         * suffit, un repère pouvait arriver avec un symbole correct **et** un
         * service inventé, et ce dernier partait en base tel quel.
         */
        service:
          !targetSlug && isPlaceService(service)
            ? (service as PlaceService)
            : undefined,
        targetSlug: targetSlug || undefined,
        glyph:
          !targetSlug && !isPlaceService(service) && isPlanGlyph(glyph)
            ? (glyph as PlanGlyph)
            : undefined,
        label: optionalText(marker.label, MAX_PLACE_NAME_LENGTH),
        note: optionalText(marker.note, MAX_PLACE_NAME_LENGTH),
      }) as PlacePlanMarker;
    })
    .filter((marker): marker is PlacePlanMarker => marker !== null);
}

/**
 * Un centimètre entier, borné par l'emprise maximale. Négatif accepté : une
 * pièce peut déborder de l'emprise pendant qu'on la déplace, et la rogner à
 * zéro la ferait sauter contre le bord sans prévenir.
 */
function cm(value: unknown): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(MAX_PLAN_EXTENT_CM, Math.max(-MAX_PLAN_EXTENT_CM, parsed));
}

/** Une emprise, elle, est une longueur : jamais nulle, jamais négative. */
function extent(value: unknown): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(MAX_PLAN_EXTENT_CM, parsed);
}

/**
 * Un angle en degrés entiers, replié dans `[-180, 180[`. C'est la valeur que
 * l'inspecteur affiche : sans ce repli, un aller-retour par la base rendrait
 * « 375° » pour une pièce qu'on a fait tourner un tour de trop.
 */
function degrees(value: unknown): number {
  const parsed = Math.round(Number(value));
  if (!Number.isFinite(parsed)) return 0;
  return ((((parsed + 180) % 360) + 360) % 360) - 180;
}

/**
 * Les sommets d'une pièce libre, en paires plates.
 *
 * Un nombre impair de valeurs décrit un point qui n'existe pas : plutôt que
 * d'inventer son ordonnée, on laisse tomber la dernière. Et sous trois sommets
 * il n'y a pas de surface — la pièce redevient son rectangle englobant.
 */
function normalizePoints(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;

  const points = value.slice(0, MAX_ROOM_POINTS * 2).map(cm);
  if (points.length % 2 === 1) points.pop();
  return points.length >= 6 ? points : undefined;
}

function normalizeRooms(value: unknown): PlanRoom[] {
  return (Array.isArray(value) ? value : [])
    .slice(0, MAX_LEVEL_ROOMS)
    .map((raw) => {
      const room = raw as Partial<PlanRoom>;
      const kind = text(room.kind, 40);
      const fill = text(room.fill, 40);
      if (!room.id) return null;

      const stair = text(room.stair, 8);
      return withoutUndefined({
        id: text(room.id, 40),
        name: text(room.name, MAX_PLACE_NAME_LENGTH),
        kind: isRoomKind(kind) ? kind : "technical",
        x: cm(room.x),
        y: cm(room.y),
        w: extent(room.w),
        h: extent(room.h),
        rot: degrees(room.rot),
        fill: isRoomFill(fill) ? fill : "plain",
        points: normalizePoints(room.points),
        stair: stair === "up" || stair === "down" ? stair : undefined,
        // Une pièce s'étiquette, sauf si on a dit le contraire.
        label: room.label !== false,
        note: optionalText(room.note, MAX_PLACE_NAME_LENGTH),
      }) as PlanRoom;
    })
    .filter((room): room is PlanRoom => room !== null);
}

function normalizeWalls(value: unknown): PlanWall[] {
  return (Array.isArray(value) ? value : [])
    .slice(0, MAX_LEVEL_WALLS)
    .map((raw) => {
      const wall = raw as Partial<PlanWall>;
      if (!wall.id) return null;
      return {
        id: text(wall.id, 40),
        x: cm(wall.x),
        y: cm(wall.y),
        w: extent(wall.w),
        h: extent(wall.h),
        rot: degrees(wall.rot),
      } satisfies PlanWall;
    })
    .filter((wall): wall is PlanWall => wall !== null);
}

function normalizeDoors(value: unknown): PlanDoor[] {
  return (Array.isArray(value) ? value : [])
    .slice(0, MAX_LEVEL_DOORS)
    .map((raw) => {
      const door = raw as Partial<PlanDoor>;
      const kind = text(door.kind, 40);
      if (!door.id) return null;
      return {
        id: text(door.id, 40),
        kind: isDoorKind(kind) ? kind : "single",
        x: cm(door.x),
        y: cm(door.y),
        w: extent(door.w),
        h: extent(door.h),
        rot: degrees(door.rot),
      } satisfies PlanDoor;
    })
    .filter((door): door is PlanDoor => door !== null);
}

function normalizeLabels(value: unknown): PlanLabel[] {
  return (Array.isArray(value) ? value : [])
    .slice(0, MAX_LEVEL_LABELS)
    .map((raw) => {
      const label = raw as Partial<PlanLabel>;
      const content = text(label.text, MAX_PLACE_NAME_LENGTH);
      // Une étiquette vide n'est rien qu'un point invisible à déplacer.
      if (!label.id || !content) return null;
      return {
        id: text(label.id, 40),
        text: content,
        x: cm(label.x),
        y: cm(label.y),
        rot: degrees(label.rot),
      } satisfies PlanLabel;
    })
    .filter((label): label is PlanLabel => label !== null);
}

function normalizeMeasures(value: unknown): PlanMeasure[] {
  return (Array.isArray(value) ? value : [])
    .slice(0, MAX_LEVEL_MEASURES)
    .map((raw) => {
      const measure = raw as Partial<PlanMeasure>;
      if (!measure.id) return null;
      return {
        id: text(measure.id, 40),
        x1: cm(measure.x1),
        y1: cm(measure.y1),
        x2: cm(measure.x2),
        y2: cm(measure.y2),
      } satisfies PlanMeasure;
    })
    .filter((measure): measure is PlanMeasure => measure !== null);
}

/**
 * Le fond de calque. Jamais rendu, mais gardé : un relevé se fait en plusieurs
 * séances, et le recaler à chaque ouverture serait le meilleur moyen qu'il ne
 * serve jamais.
 */
function normalizeUnderlay(value: unknown): PlanUnderlay | undefined {
  const underlay = value as Partial<PlanUnderlay> | undefined;
  const url = optionalUrl(underlay?.url);
  if (!url) return undefined;

  const opacity = Number(underlay?.opacity);
  return {
    url,
    width: Math.max(1, Math.round(Number(underlay?.width) || 1)),
    height: Math.max(1, Math.round(Number(underlay?.height) || 1)),
    x: cm(underlay?.x),
    y: cm(underlay?.y),
    // Une échelle nulle ferait disparaître l'image sans rien dire.
    scale: Number.isFinite(Number(underlay?.scale))
      ? Math.min(20, Math.max(0.01, Number(underlay?.scale)))
      : 1,
    opacity: Number.isFinite(opacity)
      ? Number(Math.min(1, Math.max(0, opacity)).toFixed(2))
      : 0.4,
  };
}

/**
 * Les niveaux d'un relevé. L'ordre est réécrit d'après la position dans le
 * tableau plutôt que cru sur parole : c'est la seule façon qu'un niveau inséré
 * au milieu ne partage pas son rang avec un autre.
 */
function normalizeLevels(value: unknown): PlanLevel[] {
  return (Array.isArray(value) ? value : [])
    .slice(0, MAX_PLAN_LEVELS)
    .map((raw, index) => {
      const level = raw as Partial<PlanLevel>;
      if (!level.id) return null;
      return {
        id: text(level.id, 40),
        name: text(level.name, MAX_PLACE_NAME_LENGTH),
        order: index,
        rooms: normalizeRooms(level.rooms),
        walls: normalizeWalls(level.walls),
        doors: normalizeDoors(level.doors),
        labels: normalizeLabels(level.labels),
        measures: normalizeMeasures(level.measures),
      } satisfies PlanLevel;
    })
    .filter((level): level is PlanLevel => level !== null);
}

/** L'aperçu rastérisé. Absent tant que le rendu n'a pas abouti. */
function normalizePreview(value: unknown): PlanPreview | undefined {
  const preview = value as Partial<PlanPreview> | undefined;
  const url = optionalUrl(preview?.url);
  if (!url) return undefined;
  return {
    url,
    width: Math.max(1, Math.round(Number(preview?.width) || 1)),
    height: Math.max(1, Math.round(Number(preview?.height) || 1)),
  };
}

/**
 * Met en forme ce que l'éditeur envoie. Un élément est soit un plan possédé,
 * soit l'adresse d'un plan d'ailleurs ; c'est `sourceSlug` qui les distingue.
 *
 * `borrowedFrom` est retiré au passage : c'est un champ de lecture, rempli par
 * `resolvePlans`. Le laisser entrer figerait dans le document emprunteur une
 * copie de ce qui doit rester une référence, et le premier aller-retour par
 * l'éditeur suffirait à détacher un plan sans que personne l'ait demandé.
 */
export function normalizePlans(
  value: unknown,
  ownerSlug?: string,
): StoredPlacePlan[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, MAX_PLACE_PLANS)
    .map((raw): StoredPlacePlan | null => {
      const candidate = raw as Partial<PlacePlanRef>;
      if (candidate.sourceSlug !== undefined) {
        const sourceSlug = toPlaceSlug(
          text(candidate.sourceSlug, MAX_PLACE_NAME_LENGTH),
        );
        const sourcePlanId = text(candidate.sourcePlanId, 40);
        // Un lieu ne s'emprunte pas à lui-même : il possède déjà le plan.
        if (!sourceSlug || !sourcePlanId || !candidate.id) return null;
        if (ownerSlug && sourceSlug === ownerSlug) return null;

        return {
          id: text(candidate.id, 40),
          sourceSlug,
          sourcePlanId,
        } satisfies PlacePlanRef;
      }

      // Les deux natures ont des `kind` inconciliables : les intersecter
      // donnerait `never`. On lit donc le brut avec un `kind` libre, et c'est la
      // branche ci-dessous qui décide ce qu'il devient.
      const plan = raw as Partial<Omit<ImagePlacePlan, "kind">> &
        Partial<Omit<DrawnPlacePlan, "kind">> & { kind?: string };
      const name = text(plan.name, MAX_PLACE_NAME_LENGTH);
      if (!name || !plan.id) return null;

      const common = {
        id: text(plan.id, 40),
        name,
        note: optionalText(plan.note, MAX_PLACE_TEXT_LENGTH),
        markers: normalizeMarkers(plan.markers),
      };

      // Un plan dessiné n'a pas d'image à fournir : c'est sa géométrie qui fait
      // le fond, et l'aperçu rastérisé n'arrive qu'après. Exiger `imageUrl` ici,
      // comme le fait la branche image, reviendrait à jeter en silence le
      // premier enregistrement de chaque relevé.
      if (plan.kind === "drawn") {
        return withoutUndefined({
          ...common,
          kind: "drawn",
          widthCm: extent(plan.widthCm),
          heightCm: extent(plan.heightCm),
          levels: normalizeLevels(plan.levels),
          preview: normalizePreview(plan.preview),
          underlay: normalizeUnderlay(plan.underlay),
        }) as DrawnPlacePlan;
      }

      const imageUrl = optionalUrl(plan.imageUrl);
      if (!imageUrl) return null;

      return withoutUndefined({
        ...common,
        imageUrl,
        imageWidth: Math.max(1, Math.round(Number(plan.imageWidth) || 1)),
        imageHeight: Math.max(1, Math.round(Number(plan.imageHeight) || 1)),
      }) as ImagePlacePlan;
    })
    .filter((plan): plan is StoredPlacePlan => plan !== null);
}

/**
 * Un seul plan possédé, tel que `savePlacePlans` l'écrirait ; `null` s'il ne
 * tient pas debout, ou si c'est un emprunt. Pour une contribution, qui propose
 * un plan à la fois.
 */
export function normalizePlacePlan(
  value: unknown,
  ownerSlug: string,
): Exclude<StoredPlacePlan, PlacePlanRef> | null {
  const [plan] = normalizePlans([value], ownerSlug);
  return plan && !isPlacePlanRef(plan) ? plan : null;
}

/** Quatre décimales : le dix-millième de la largeur est déjà sous le pixel. */
function clampFraction(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Number(Math.min(1, Math.max(0, parsed)).toFixed(4));
}
