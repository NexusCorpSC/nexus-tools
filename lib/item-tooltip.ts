/**
 * Parsing of an in-game item tooltip, as read from a screenshot by OCR. The
 * tooltip shown over a box of ore in a cargo grid or a backpack:
 *
 *   Laranite
 *   Capacity: 1.00SCU
 *   [Laranite]  [510]  [0.063 SCU]
 *
 * names the box, its size, then one line a resource it holds: the resource,
 * its quality out of 1000 and how much of it there is. The tooltip of any
 * other object:
 *
 *   Reclaimed Water
 *   Volume: 1000 µSCU
 *   Contents Remaining: 100%
 *   HEI: 44
 *   Effects: Hydrating, Toxic
 *   Filtered water that has been reclaimed from various sources.
 *
 * names the object, then its properties. The first is a resource lot, the
 * second one object.
 *
 * The same file lives in nexus-app (`src/lib/item-tooltip.ts`) and Nexus Tools
 * (`lib/item-tooltip.ts`): keep them the same.
 */

import { REFINED_MATERIALS, snapMaterial } from "@/lib/refinery-work-order";

/**
 * The resources a tooltip may name: what a refinery hands back, plus the gems
 * and raw minerals only ever held as they were mined — which must be known
 * too, or "Janalite" would be snapped to Laranite.
 */
export const TOOLTIP_RESOURCES = [
  ...REFINED_MATERIALS,
  "Aphorite",
  "Beradom",
  "Carinite",
  "Dolivine",
  "Feynmaline",
  "Glacosite",
  "Hadanite",
  "Jaclium",
  "Janalite",
  "Raw Ice",
  "Saldynium",
] as const;

const snapResource = (read: string) => snapMaterial(read, TOOLTIP_RESOURCES);

/** The units the game counts volumes in. */
export const TOOLTIP_UNITS = ["SCU", "cSCU", "µSCU"] as const;
export type TooltipUnit = (typeof TOOLTIP_UNITS)[number];

export interface TooltipLot {
  /** The resource or object, snapped to a known resource when OCR came close. */
  name: string;
  /** Out of 1000, for a resource; missing for an object or when unreadable. */
  quality?: number;
  /** How much: a volume in `unit` for a resource, a count for an object. */
  quantity?: number;
  /** The unit of a resource's volume; missing for an object, counted. */
  unit?: TooltipUnit;
  /** The line as OCR gave it, to show next to a doubtful reading. */
  raw: string;
  /** True when the name is a known resource. */
  known: boolean;
}

export interface TooltipParseResult {
  /** `resource` for a box of ore and the like, `item` for any other object. */
  kind: "resource" | "item" | null;
  /** The tooltip's first line, the box's or the object's name. */
  title?: string;
  /** What to add: the resources a box holds, or the object itself. */
  lots: TooltipLot[];
  /** The object's own volume ("Volume: 1000 µSCU"), for an object. */
  volume?: { quantity: number; unit: TooltipUnit };
  /** Whether lines labelled as a tooltip's are ("Volume:", "Capacity:"…). */
  labelled: boolean;
}

/**
 * The labels a tooltip's property lines open with. Only their first letters
 * are matched, OCR often clipping or mangling the end of a word.
 */
const LABEL =
  /^(?:capacit|volum|content|hei\b|effect|mass|size|grade|class|manufactur|type|item type|damage|durab|armor|temperat|radiation|ammo|rate|range|power|em\b|ir\b|cs\b|heal|nutri|hydra)/i;

/** "Name: value", whatever the name is, as far as OCR kept the colon. */
const LABELLED = /^[A-Za-z][A-Za-z .'-]{1,30}:\s*[^\s.:_*]/;

/**
 * A volume: a number then a unit, "0.063 SCU", "1.00SCU", "1000 µSCU". OCR
 * reads the micro sign as "u", "p", "y", "μ" and more, and may cut a space
 * into the unit.
 */
const VOLUME = /(\d+(?:[.,]\d+)?)\s*(c|µ|μ|u|p|y|mu|\|j)?\s*s\s*c\s*u\b/i;

function unitOf(prefix: string | undefined): TooltipUnit {
  if (!prefix) return "SCU";
  return prefix.toLowerCase() === "c" ? "cSCU" : "µSCU";
}

function readDecimal(raw: string): number | undefined {
  // "1,250" is a thousand and more, "0,063" a decimal comma.
  const value = Number(
    /^\d{1,3},\d{3}$/.test(raw) && !raw.startsWith("0,")
      ? raw.replace(",", "")
      : raw.replace(",", "."),
  );
  return Number.isFinite(value) ? value : undefined;
}

/** A volume found in a line, and what comes before it. */
function readVolume(
  line: string,
): { quantity: number; unit: TooltipUnit; before: string } | null {
  const match = line.match(VOLUME);
  if (!match || match.index === undefined) return null;
  // The volume closes the line: "0/12 SCU of Iron" is a mission, not a lot.
  if (/[A-Za-z0-9]/.test(line.slice(match.index + match[0].length))) {
    return null;
  }
  const quantity = readDecimal(match[1]);
  if (quantity === undefined) return null;
  return {
    quantity,
    unit: unitOf(match[2]),
    before: line.slice(0, match.index),
  };
}

/**
 * A resource line, "Laranite 510 0.063 SCU": a name, a quality, a volume.
 * The coloured tags around each are read as stray brackets and bars.
 */
function readResourceLine(line: string): TooltipLot | null {
  const volume = readVolume(line);
  if (!volume) return null;

  const before = volume.before.replace(/[[\]|(){}]/g, " ").trim();
  const qualityMatch = before.match(/(?:^|\s)(\d{1,4})\s*$/);
  const quality = qualityMatch ? Number(qualityMatch[1]) : undefined;
  const rawName = (qualityMatch ? before.slice(0, qualityMatch.index) : before)
    .replace(/[^\p{L}\s()'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  // A quality is what sets a resource line apart from "Volume: 1000 µSCU".
  if (quality === undefined || quality > 1000) return null;

  const { name, known } = rawName
    ? snapResource(rawName)
    : { name: "", known: false };

  return {
    name,
    quality,
    quantity: volume.quantity,
    unit: volume.unit,
    raw: line,
    known,
  };
}

/** The tooltip's title: a first line of words, not a label. */
function readTitle(lines: string[]): string | undefined {
  for (const line of lines) {
    // The title comes first: a label or a volume before it means there is
    // none, and a resource line is never taken for one.
    if (LABELLED.test(line) || LABEL.test(line) || readVolume(line)) {
      return undefined;
    }
    const cleaned = line
      .replace(/[^\p{L}\p{N}\s()'.&-]/gu, " ")
      .replace(/\s+/g, " ")
      .trim()
      // What OCR makes of the icons at the end of the line: ".:", "_:", "*".
      .replace(/[\s.&'-]+$/u, "");
    if (cleaned.replace(/[^\p{L}]/gu, "").length >= 3) return cleaned;
  }
  return undefined;
}

/**
 * Reads an item tooltip out of the OCR text: a box's resources, each with its
 * quality and volume, or else the object the tooltip names, counted one.
 */
export function parseItemTooltipText(text: string): TooltipParseResult {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const labelled = lines.some(
    (line) => LABELLED.test(line) && LABEL.test(line),
  );
  const title = readTitle(lines);

  const resources: TooltipLot[] = [];
  let volume: TooltipParseResult["volume"];
  for (const line of lines) {
    if (LABELLED.test(line)) {
      if (/^volum/i.test(line)) {
        const read = readVolume(line);
        if (read) volume = { quantity: read.quantity, unit: read.unit };
      }
      continue;
    }
    const lot = readResourceLine(line);
    if (lot) resources.push(lot);
  }

  if (resources.length > 0) {
    // A tag whose name OCR lost is the box's own resource: a box of ore is
    // named after what it holds.
    const titled = title ? snapResource(title) : undefined;
    return {
      kind: "resource",
      title,
      labelled,
      lots: resources.map((lot) =>
        lot.name || !titled ? lot : { ...lot, ...titled },
      ),
    };
  }

  if (title && labelled) {
    return {
      kind: "item",
      title,
      labelled,
      volume,
      lots: [{ name: title, quantity: 1, raw: title, known: false }],
    };
  }

  return { kind: null, title, labelled, lots: [] };
}

/**
 * Whether a capture reads as an item tooltip rather than anything else on
 * screen — a weapon's stats, a kiosk's list, a contract — which the app's
 * capture would otherwise search for: resource lines under a labelled box,
 * or under a title that is itself a resource; or an object whose volume was
 * read, as every object's tooltip gives it.
 */
export function isItemTooltip(result: TooltipParseResult): boolean {
  if (result.lots.length === 0) return false;
  if (result.kind === "resource") {
    return (
      result.labelled ||
      (result.title !== undefined && snapResource(result.title).known)
    );
  }
  return result.kind === "item" && result.volume !== undefined;
}
