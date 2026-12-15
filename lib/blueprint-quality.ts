/**
 * Simulation de la qualité des matériaux d'un blueprint : chaque emplacement
 * (Frame, Stock, Barrel…) reçoit un matériau de qualité 0 à 1000, qui
 * modifie certaines propriétés de l'objet fabriqué.
 *
 * Règles (données du jeu via le wiki, calculs alignés sur scmdb.net) :
 *   - sur un emplacement, l'effet d'une propriété suit sa courbe par tronçons
 *     linéaires (`segments`) ;
 *   - quand plusieurs emplacements touchent la même propriété, leurs écarts
 *     s'additionnent : ×0,834 (−16,6 %) et ×0,885 (−11,5 %) donnent −28,1 % ;
 *   - une statistique touchée par plusieurs propriétés (le DPS par la cadence
 *     et les dégâts) multiplie leurs effets.
 *
 * Ce fichier existe dans nexus-tools (lib/blueprint-quality.ts) et dans
 * nexus-app (src/lib/blueprint-quality.ts) : les deux doivent rester
 * identiques, à l'import des types près (@/types/crafting, @/types/nexus).
 */

import type {
  BlueprintCraftedStat,
  BlueprintQualityModifier,
  BlueprintRecipe,
  BlueprintRecipeComponent,
} from "@/types/crafting";

export const QUALITY_MIN = 0;
export const QUALITY_MAX = 1000;
/** La qualité « de base » : celle où les courbes usuelles valent ×1. */
export const QUALITY_BASE = 500;

export type QualityPreset = "min" | "base" | "half" | "max";
export const QUALITY_PRESETS: QualityPreset[] = ["min", "base", "half", "max"];

/** Le sens dans lequel une propriété est meilleure, quand l'import ne le dit pas. */
const BETTER_WHEN: Record<string, "higher" | "lower"> = {
  weapon_recoil_smoothness: "lower",
  weapon_recoil_handling: "lower",
  weapon_recoil_kick: "lower",
  quantum_fuelrequirement: "lower",
};

export function clampQuality(value: number): number {
  if (!Number.isFinite(value)) return QUALITY_MIN;
  return Math.min(QUALITY_MAX, Math.max(QUALITY_MIN, Math.round(value)));
}

/** Les emplacements qui ont au moins un effet de qualité. */
export function hasQualityModifiers(recipe: BlueprintRecipe | undefined) {
  return Boolean(
    recipe?.components.some((component) => component.modifiers?.length),
  );
}

/** La qualité minimale acceptée par l'option choisie d'un emplacement. */
export function componentMinQuality(
  component: BlueprintRecipeComponent,
  optionIndex = 0,
): number {
  const option = component.options[optionIndex] ?? component.options[0];
  return clampQuality(option?.minQuality ?? QUALITY_MIN);
}

/**
 * La qualité « de base » d'un emplacement : la plus haute où ses effets
 * multiplicateurs valent encore ×1 (500 pour une courbe ×1,2 → ×0,8), comme
 * scmdb. Sans effet qui passe par ×1 : 500.
 */
export function neutralQuality(component: BlueprintRecipeComponent): number {
  let neutral: number | null = null;
  for (const modifier of component.modifiers ?? []) {
    if (modifier.mode !== "multiplier") continue;
    for (const segment of modifier.segments) {
      if (segment.end === segment.start) continue;
      const t = (1 - segment.start) / (segment.end - segment.start);
      if (t <= 0 || t > 1) continue;
      const quality = Math.round(
        segment.from + t * (segment.to - segment.from),
      );
      neutral = Math.max(neutral ?? QUALITY_MIN, quality);
    }
  }
  return clampQuality(neutral ?? QUALITY_BASE);
}

/**
 * Min : la qualité minimale de l'option ; Base : la qualité neutre ;
 * 50 % : à mi-chemin entre la base et le maximum ; Max : 1000.
 */
export function presetQuality(
  preset: QualityPreset,
  component: BlueprintRecipeComponent,
  optionIndex = 0,
): number {
  const min = componentMinQuality(component, optionIndex);
  const base = Math.max(min, neutralQuality(component));
  switch (preset) {
    case "min":
      return min;
    case "base":
      return base;
    case "half":
      return clampQuality((base + QUALITY_MAX) / 2);
    case "max":
      return QUALITY_MAX;
  }
}

/** L'effet d'un modificateur à une qualité donnée (×m ou +a). */
export function modifierAt(
  modifier: BlueprintQualityModifier,
  quality: number,
): number {
  const neutral = modifier.mode === "additive" ? 0 : 1;
  const segments = [...modifier.segments].sort((a, b) => a.from - b.from);
  if (segments.length === 0) return neutral;
  const q = clampQuality(quality);
  // Le dernier tronçon commencé : couvre aussi les trous (500 → 501).
  let segment = segments[0];
  for (const candidate of segments)
    if (candidate.from <= q) segment = candidate;
  const span = segment.to - segment.from;
  const t = span > 0 ? Math.min(1, Math.max(0, (q - segment.from) / span)) : 0;
  const value = segment.start + (segment.end - segment.start) * t;
  return modifier.mode === "additive" ? Math.round(value) : value;
}

export type QualityEffect = {
  key: string;
  label: string;
  mode: BlueprintQualityModifier["mode"];
  betterWhen: "higher" | "lower" | "neutral";
  /** ×m pour un multiplicateur, +a pour un ajout. */
  value: number;
};

export function betterWhen(
  modifier: Pick<BlueprintQualityModifier, "key" | "betterWhen">,
): "higher" | "lower" | "neutral" {
  return modifier.betterWhen ?? BETTER_WHEN[modifier.key] ?? "higher";
}

/**
 * L'effet total de chaque propriété, tous emplacements confondus.
 * `qualities[i]` est la qualité du matériau de `components[i]`.
 */
export function combineEffects(
  components: BlueprintRecipeComponent[],
  qualities: number[],
): Map<string, QualityEffect> {
  const effects = new Map<string, QualityEffect>();
  components.forEach((component, index) => {
    const quality = qualities[index] ?? QUALITY_BASE;
    for (const modifier of component.modifiers ?? []) {
      const value = modifierAt(modifier, quality);
      const delta = modifier.mode === "additive" ? value : value - 1;
      const current = effects.get(modifier.key);
      if (current) {
        current.value += delta;
      } else {
        effects.set(modifier.key, {
          key: modifier.key,
          label: modifier.label,
          mode: modifier.mode,
          betterWhen: betterWhen(modifier),
          value: (modifier.mode === "additive" ? 0 : 1) + delta,
        });
      }
    }
  });
  return effects;
}

/** La valeur d'une statistique de l'objet fabriqué, effets appliqués. */
export function craftedStatValue(
  stat: BlueprintCraftedStat,
  effects: Map<string, QualityEffect>,
): number {
  let value = stat.value;
  for (const key of stat.keys) {
    const effect = effects.get(key);
    if (!effect) continue;
    value =
      effect.mode === "additive" ? value + effect.value : value * effect.value;
  }
  return value;
}

/**
 * Écart relatif en %, `null` quand la base est nulle. Rapporté à la base
 * signée : −90 °C → −100 °C est un effet de +11 %, comme le multiplicateur.
 */
export function percentDelta(base: number, value: number): number | null {
  if (base === 0) return null;
  return (value / base - 1) * 100;
}

export type DeltaTone = "better" | "worse" | "neutral";

/** Un écart est-il une amélioration, vu le sens de la propriété ? */
export function deltaTone(
  direction: "higher" | "lower" | "neutral",
  delta: number,
): DeltaTone {
  if (Math.abs(delta) < 1e-9 || direction === "neutral") return "neutral";
  return delta > 0 === (direction === "higher") ? "better" : "worse";
}

/** Le ton d'un effet : son écart au neutre, jugé selon le sens de la propriété. */
export function effectTone(effect: QualityEffect): DeltaTone {
  return deltaTone(
    effect.betterWhen,
    effect.mode === "additive" ? effect.value : effect.value - 1,
  );
}

/**
 * Le ton d'une statistique : chaque propriété qui la touche est jugée sur son
 * effet (le sens du jeu porte sur le multiplicateur, pas sur le signe de la
 * valeur). Des effets contraires donnent un ton neutre.
 */
export function statTone(
  stat: BlueprintCraftedStat,
  effects: Map<string, QualityEffect>,
): DeltaTone {
  const tones = stat.keys
    .map((key) => effects.get(key))
    .filter((effect): effect is QualityEffect => Boolean(effect))
    .map(effectTone)
    .filter((tone) => tone !== "neutral");
  if (tones.length === 0) return "neutral";
  return tones.every((tone) => tone === tones[0]) ? tones[0] : "neutral";
}

/** Les qualités dans l'URL : `?q=915,788,656`. */
export function parseQualities(
  raw: string | null | undefined,
  count: number,
): number[] | null {
  if (!raw) return null;
  const parts = raw.split(",");
  if (parts.length !== count) return null;
  const values = parts.map((part) => Number(part));
  if (values.some((value) => !Number.isFinite(value))) return null;
  return values.map(clampQuality);
}

export function formatQualities(qualities: number[]): string {
  return qualities.map(clampQuality).join(",");
}
