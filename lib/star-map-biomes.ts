/**
 * Les climats d'un corps, lus sur la couleur de sa carte de surface.
 *
 * La carte de Nyx I est peinte par climat (humidité et température des
 * fichiers du jeu) : cinq teintes nettes, que le relief ombré éclaircit ou
 * assombrit sans changer. La teinte suffit donc à dire le climat d'un point,
 * sans autre donnée à publier. Les autres corps portent leur couleur réelle :
 * on n'en tire pas de climat.
 *
 * Les seuils servent ici et dans le shader de la sphère
 * (`BIOME_GLSL`) : une seule source, pour que la liste et l'image disent la
 * même chose.
 */

import type { LatLon } from "@/lib/planet-map-geometry";

/** Dans l'ordre où le shader les numérote. */
export const BIOMES = [
  "ocean",
  "humid",
  "temperate",
  "arid",
  "highland",
] as const;

export type Biome = (typeof BIOMES)[number];

/** La couleur de chaque climat dans l'interface, proche de celle de la carte. */
export const BIOME_COLOR: Record<Biome, string> = {
  ocean: "#3d86b8",
  humid: "#3fae86",
  temperate: "#93b96b",
  arid: "#d98544",
  highland: "#e6ebef",
};

/** Les corps dont la carte est peinte par climat. */
export const BIOME_BODIES: ReadonlySet<string> = new Set(["nyx-i"]);

/** Sous cette saturation, c'est du blanc : les hauts plateaux. */
const WHITE_SATURATION = 0.16;
/** Les bornes de teinte, en degrés, entre aride, tempéré, humide et océan. */
const HUE_TEMPERATE = 55;
const HUE_HUMID = 120;
const HUE_OCEAN = 172;

/** Le climat d'un pixel de la carte, en composantes de 0 à 255. */
export function biomeOfColor(r: number, g: number, b: number): Biome {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (max === 0) return "ocean";
  if (delta / max < WHITE_SATURATION) return "highland";
  const sector =
    max === r
      ? (g - b) / delta
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4;
  const hue = (sector * 60 + 360) % 360;
  if (hue < HUE_TEMPERATE) return "arid";
  if (hue < HUE_HUMID) return "temperate";
  if (hue < HUE_OCEAN) return "humid";
  return "ocean";
}

/** La même règle pour le shader : `biomeOf(couleur)` rend l'indice de `BIOMES`. */
export const BIOME_GLSL = /* glsl */ `
float biomeOf(vec3 c){
  float mx = max(c.r, max(c.g, c.b)); float d = mx - min(c.r, min(c.g, c.b));
  if (mx <= 0.0) return 0.0;
  if (d / mx < ${WHITE_SATURATION.toFixed(3)}) return 4.0;
  float h = mx == c.r ? (c.g - c.b) / d : mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  h = mod(h * 60.0 + 360.0, 360.0);
  if (h < ${HUE_TEMPERATE.toFixed(1)}) return 3.0;
  if (h < ${HUE_HUMID.toFixed(1)}) return 2.0;
  if (h < ${HUE_OCEAN.toFixed(1)}) return 1.0;
  return 0.0;
}
`;

/** Une carte de surface réduite, en RGBA, prête à être lue. */
export type SurfacePixels = {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
};

/**
 * Le climat à cette latitude et longitude : le plus présent des neuf pixels
 * autour du point, pour qu'une ombre du relief ou un bord de couleur ne
 * décide pas seul.
 */
export function biomeAt(map: SurfacePixels, { lat, lon }: LatLon): Biome {
  const { width, height, data } = map;
  const x = Math.floor(((lon + 180) / 360) * width);
  const y = Math.floor(((90 - lat) / 180) * height);
  const votes = new Map<Biome, number>();
  let best: Biome = "ocean";
  // Le pixel du centre en premier : à égalité, c'est lui qui l'emporte.
  for (const [dx, dy] of [
    [0, 0],
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const px = (((x + dx) % width) + width) % width;
    const py = Math.max(0, Math.min(height - 1, y + dy));
    const at = (py * width + px) * 4;
    const biome = biomeOfColor(data[at], data[at + 1], data[at + 2]);
    const count = (votes.get(biome) ?? 0) + 1;
    votes.set(biome, count);
    if (count > (votes.get(best) ?? 0)) best = biome;
  }
  return best;
}

/** La taille à laquelle on lit la carte : ~3 km par pixel sur Nyx I. */
const READ_WIDTH = 2048;

/** Avant de redemander une carte qui n'est pas venue, en millisecondes. */
const RETRY_DELAY = 1500;

/** Charge la carte d'un corps et la réduit. Dans le navigateur seulement. */
export async function loadSurface(
  url: string,
  signal?: AbortSignal,
): Promise<SurfacePixels> {
  const get = () => fetch(url, { signal });
  // Une coupure passagère ne prive pas des climats : on réessaie une fois.
  const response = await get().catch(async () => {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
    signal?.throwIfAborted();
    return get();
  });
  if (!response.ok) throw new Error(`surface map: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
  });
  const width = Math.min(READ_WIDTH, bitmap.width);
  const height = Math.round((bitmap.height / bitmap.width) * width);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("surface map: no 2d context");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return {
    width,
    height,
    data: context.getImageData(0, 0, width, height).data,
  };
}
