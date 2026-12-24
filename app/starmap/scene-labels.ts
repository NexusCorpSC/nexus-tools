/**
 * Où écrire les noms de la Star Map sans qu'ils se marchent dessus. Pur : la
 * scène donne des points à l'écran par ordre d'importance, ceci répond qui
 * s'écrit, de quel côté, et qui se réduit à son repère.
 */

/** Un nom à placer, le plus important d'abord dans la liste. */
export type LabelBox = {
  /** Le repère, en pixels. */
  x: number;
  y: number;
  /** La largeur du nom, repère compris. */
  width: number;
  /** Le demi-côté du repère ; une bulle est plus large qu'un point. */
  radius?: number;
  /** S'écrit toujours, quitte à descendre un peu (une planète, une ville). */
  must?: boolean;
  /** Ne montre jamais que son repère ; le nom vient au survol. */
  iconOnly?: boolean;
  /** Sans place pour son nom, disparaît au lieu de laisser son repère. */
  optional?: boolean;
};

export type LabelSpot = {
  y: number;
  /** De quel côté du repère s'écrit le nom, `icon` : le repère seul. */
  side: "right" | "left" | "icon" | "none";
};

const LINE = 17;
const ICON = 7;

type Rect = [left: number, top: number, right: number, bottom: number];

const overlaps = (a: Rect, b: Rect) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * `view` : les bords gauche et droit de ce qui se voit. Un nom qui les
 * dépasserait passe de l'autre côté de son repère, s'il y a la place.
 */
export function arrangeLabels(
  boxes: LabelBox[],
  view: readonly [left: number, right: number] = [-Infinity, Infinity],
): LabelSpot[] {
  const taken: Rect[] = [];
  const free = (rect: Rect) => !taken.some((other) => overlaps(rect, other));
  const right = (box: LabelBox, y: number): Rect => [
    box.x - ICON,
    y - LINE / 2,
    box.x + box.width,
    y + LINE / 2,
  ];
  const left = (box: LabelBox, y: number): Rect => [
    box.x - box.width,
    y - LINE / 2,
    box.x + ICON,
    y + LINE / 2,
  ];
  const icon = ({ x, y, radius = ICON }: LabelBox): Rect => [
    x - radius,
    y - radius,
    x + radius,
    y + radius,
  ];

  return boxes.map((box) => {
    const take = (rect: Rect, spot: LabelSpot) => {
      taken.push(rect);
      return spot;
    };
    if (!box.iconOnly) {
      const rightFree = free(right(box, box.y));
      const leftFree = free(left(box, box.y));
      const fitsRight = box.x + box.width <= view[1];
      const fitsLeft = box.x - box.width >= view[0];
      if (rightFree && (fitsRight || !(leftFree && fitsLeft)))
        return take(right(box, box.y), { y: box.y, side: "right" });
      if (leftFree && (fitsLeft || !box.must))
        return take(left(box, box.y), { y: box.y, side: "left" });
      if (box.must) {
        let y = box.y;
        for (let tries = 0; tries < 4 && !free(right(box, y)); tries++)
          y += LINE + 1;
        return take(right(box, y), { y, side: "right" });
      }
    }
    if (box.optional) return { y: box.y, side: "none" };
    return take(icon(box), { y: box.y, side: "icon" });
  });
}

/**
 * Réunit les points trop proches pour se distinguer à l'écran. Chaque groupe
 * se forme autour de son premier point : l'ordre ne changeant pas d'une image
 * à l'autre, les groupes ne clignotent pas pendant qu'on tourne.
 */
export function groupPoints(
  points: readonly { x: number; y: number }[],
  reach: number,
): number[][] {
  const groups: number[][] = [];
  points.forEach((point, index) => {
    const near = groups.find((group) => {
      const first = points[group[0]];
      return Math.hypot(first.x - point.x, first.y - point.y) < reach;
    });
    if (near) near.push(index);
    else groups.push([index]);
  });
  return groups;
}
