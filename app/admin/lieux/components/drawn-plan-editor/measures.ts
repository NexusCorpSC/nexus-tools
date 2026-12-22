"use client";

import { PLAN_THEME } from "@/lib/plan-render";
import { PLACE_SERVICE_GLYPHS, PLAN_GLYPHS } from "@/lib/plan-symbols";
import type { PlacePlanMarker, RoomFill } from "@/types/places";
import type { PlanTool } from "./use-plan-draft";

/** La taille d'une porte posée d'un clic, en centimètres. */
export const DOOR_CM = { w: 130, h: 40 };

/**
 * À quelle distance d'une paroi un clic compte encore comme « sur ce mur », en
 * centimètres. Une demi-porte : au-delà, on visait manifestement autre chose, et
 * accrocher quand même donnerait une porte posée de travers au milieu du vide.
 */
export const DOOR_REACH_CM = DOOR_CM.w / 2;

/** En deçà, un glisser est un clic qui a tremblé, pas une pièce. */
export const MIN_ROOM_CM = 50;

/** La graduation des règles, en pixels d'écran à l'échelle 1. */
export const RULER_STEP = 60;

/**
 * Les types d'image que `app/api/lieux/upload/route.ts` accepte, et
 * l'extension que chacun donne au fichier déposé.
 */
export const UNDERLAY_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export type Drag =
  | { kind: "draw"; tool: PlanTool; x: number; y: number }
  /*
   * Un déplacement porte l'état de la pièce **au début du geste**, pas son
   * état courant. Une pièce libre garde ses sommets en centimètres absolus :
   * la bouger, c'est translater le contour autant que la boîte, et recalculer
   * la translation depuis l'origine plutôt que de la cumuler à chaque
   * correctif — un glissement en produit une soixantaine, et les cumuler
   * dérive.
   */
  | {
      kind: "move";
      id: string;
      dx: number;
      dy: number;
      x0: number;
      y0: number;
      points?: number[];
    }
  | { kind: "vertex"; id: string; index: number }
  | { kind: "resize"; id: string }
  | { kind: "rotate"; id: string; cx: number; cy: number }
  | null;

export function fillStyle(fill: RoomFill): {
  background: string;
  border: string;
} {
  switch (fill) {
    case "mass":
      return { background: PLAN_THEME.mass, border: PLAN_THEME.wall };
    case "corridor":
      return { background: PLAN_THEME.corridor, border: PLAN_THEME.wall };
    case "objective":
      return {
        background: "rgba(242, 180, 65, 0.16)",
        border: PLAN_THEME.accent,
      };
    case "access":
      return {
        background: "rgba(79, 217, 138, 0.14)",
        border: PLAN_THEME.access,
      };
    case "none":
      return { background: "transparent", border: PLAN_THEME.wall };
    default:
      return { background: PLAN_THEME.room, border: PLAN_THEME.wall };
  }
}

/** Des centimètres en mètres, écrits comme le reste de l'interface. */
export function metres(cm: number): string {
  return (cm / 100).toFixed(2).replace(".", ",");
}

/**
 * Une graduation, en mètres. Sous les dix mètres l'entier ment trop — à fort
 * zoom, trois graduations d'affilée diraient « 0 » —, au-dessus la décimale ne
 * sert à rien.
 */
export function rulerLabel(metresFromOrigin: number): string {
  if (metresFromOrigin === 0) return "0";
  return metresFromOrigin < 10
    ? metresFromOrigin.toFixed(1).replace(".", ",")
    : String(Math.round(metresFromOrigin));
}

/**
 * Le tracé d'un repère, quelle que soit la nature de ce qu'il désigne.
 *
 * L'ordre est celui de la normalisation — cible, puis service, puis symbole —
 * et pas l'inverse. La base ne garde qu'une seule nature, mais un document
 * écrit avant ce lot, ou par une version plus ancienne, peut en porter deux :
 * le dessin doit alors montrer celle qui compte, pas celle qui vient en
 * dernier.
 */
export function markerPath(marker: PlacePlanMarker): string {
  if (marker.targetSlug) return PLAN_GLYPHS.spawn;
  if (marker.service) return PLACE_SERVICE_GLYPHS[marker.service];
  if (marker.glyph) return PLAN_GLYPHS[marker.glyph];
  return PLAN_GLYPHS.spawn;
}

/** La boîte englobante d'une suite de sommets, pour une pièce libre. */
export function boundsOf(points: number[]) {
  const xs = points.filter((unused, index) => index % 2 === 0);
  const ys = points.filter((unused, index) => index % 2 === 1);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    w: Math.max(1, Math.max(...xs) - x),
    h: Math.max(1, Math.max(...ys) - y),
  };
}
