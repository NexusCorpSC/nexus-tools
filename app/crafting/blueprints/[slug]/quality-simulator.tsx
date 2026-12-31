"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  BlueprintCraftedStat,
  BlueprintQualityModifier,
  BlueprintRecipe,
} from "@/types/crafting";
import {
  QUALITY_MAX,
  QUALITY_PRESETS,
  betterWhen,
  clampQuality,
  combineEffects,
  componentMinQuality,
  craftedStatValue,
  deltaTone,
  effectTone,
  formatQualities,
  modifierAt,
  parseQualities,
  percentDelta,
  presetQuality,
  statTone,
  type DeltaTone,
  type QualityPreset,
} from "@/lib/blueprint-quality";
import { cn } from "@/lib/utils";

const TONE_CLASS: Record<DeltaTone, string> = {
  better: "text-emerald-400",
  worse: "text-red-400",
  neutral: "text-nexus-accent/75",
};

function useNumber() {
  const locale = useLocale();
  return useMemo(() => {
    const cache = new Map<number, Intl.NumberFormat>();
    const get = (digits: number) => {
      let format = cache.get(digits);
      if (!format) {
        format = new Intl.NumberFormat(locale, {
          maximumFractionDigits: digits,
        });
        cache.set(digits, format);
      }
      return format;
    };
    return {
      value(value: number) {
        const abs = Math.abs(value);
        const digits = abs >= 1000 ? 0 : abs >= 100 ? 1 : abs >= 1 ? 2 : 5;
        return get(digits).format(value);
      },
      /** Un multiplicateur de courbe : ×0,925, ×1,2. */
      ratio(value: number) {
        return get(3).format(value);
      },
      fixed(value: number, digits: number) {
        return new Intl.NumberFormat(locale, {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        }).format(value);
      },
    };
  }, [locale]);
}

/**
 * Simulateur de qualité des matériaux : un curseur par emplacement, l'effet
 * de chaque qualité sur les propriétés, et les statistiques de l'objet
 * fabriqué avant et après. Les qualités sont gardées dans l'URL (`?q=`) pour
 * partager une combinaison.
 */
export function QualitySimulator({ recipe }: { recipe: BlueprintRecipe }) {
  const t = useTranslations("Crafting.Blueprints.Quality");
  const number = useNumber();
  const components = recipe.components;
  const [options, setOptions] = useState<number[]>(() =>
    components.map(() => 0),
  );
  const [qualities, setQualities] = useState<number[]>(() =>
    components.map((component) => presetQuality("base", component)),
  );
  // L'URL ne change qu'une fois une qualité choisie, pas à la simple visite.
  const [touched, setTouched] = useState(false);

  // Une combinaison partagée par lien.
  useEffect(() => {
    const shared = parseQualities(
      new URLSearchParams(window.location.search).get("q"),
      components.length,
    );
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique de l'URL au montage
    if (shared) setQualities(shared);
  }, [components.length]);

  useEffect(() => {
    if (!touched) return;
    const url = new URL(window.location.href);
    url.searchParams.set("q", formatQualities(qualities));
    window.history.replaceState(window.history.state, "", url);
  }, [qualities, touched]);

  const effects = useMemo(
    () => combineEffects(components, qualities),
    [components, qualities],
  );

  const label = (key: string, fallback: string) =>
    t.has(`props.${key}`) ? t(`props.${key}`) : fallback;
  const statLabel = (stat: BlueprintCraftedStat) =>
    t.has(`stats.${stat.id}`) ? t(`stats.${stat.id}`) : stat.id;
  // « Burst #2 » : deux modes du même nom, numérotés à l'import.
  const modeLabel = (group: string) => {
    const [, name = group, rank] = /^(.*?)(?: ?#(\d+))?$/.exec(group) ?? [];
    const label = name && t.has(`modes.${name}`) ? t(`modes.${name}`) : name;
    return rank ? `${label} #${rank}`.trim() : label;
  };

  const setQuality = (index: number, value: number) => {
    setTouched(true);
    setQualities((current) =>
      current.map((quality, i) =>
        i === index
          ? Math.max(
              componentMinQuality(components[i], options[i]),
              clampQuality(value),
            )
          : quality,
      ),
    );
  };

  const applyPreset = (preset: QualityPreset) => {
    setTouched(true);
    setQualities(
      components.map((component, index) =>
        presetQuality(preset, component, options[index]),
      ),
    );
  };

  const stats = recipe.craftedStats ?? [];
  const covered = new Set(stats.flatMap((stat) => stat.keys));
  const uncovered = [...effects.values()].filter(
    (effect) => !covered.has(effect.key),
  );
  const groups = [...new Set(stats.map((stat) => stat.group ?? ""))];

  const deltaCell = (delta: number | null, tone: DeltaTone) => (
    <td
      className={cn(
        "whitespace-nowrap px-3 py-1.5 text-right font-mono text-xs tabular-nums",
        TONE_CLASS[tone],
      )}
    >
      {delta === null || Math.abs(delta) < 0.005
        ? "—"
        : `${delta > 0 ? "+" : ""}${number.fixed(delta, 2)} %`}
    </td>
  );

  return (
    <section className="space-y-4" aria-labelledby="quality-simulator-title">
      <div>
        <h2
          id="quality-simulator-title"
          className="text-sm font-semibold uppercase tracking-wide"
        >
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-nexus-accent/75">{t("intro")}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-nexus-accent/15 bg-nexus-bg/60 px-3 py-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-nexus-accent/75">
          {t("presets")}
        </span>
        {QUALITY_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => applyPreset(preset)}
            className="rounded border border-nexus-accent/25 px-2.5 py-1 text-xs font-medium hover:border-nexus-primary hover:text-nexus-primary"
          >
            {t(`preset.${preset}`)}
          </button>
        ))}
      </div>

      {(stats.length > 0 || uncovered.length > 0) && (
        <div className="overflow-hidden rounded-lg border border-nexus-accent/15">
          <table className="w-full text-sm">
            <caption className="bg-nexus-bg px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-nexus-primary">
              {t("productStats")}
            </caption>
            <thead className="border-b border-nexus-accent/15 text-xs text-nexus-accent/75">
              <tr>
                <th className="px-3 py-1.5 text-left font-medium">
                  {t("stat")}
                </th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t("base")}
                </th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t("modified")}
                </th>
                <th className="px-3 py-1.5 text-right font-medium">
                  {t("delta")}
                </th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group || "-"} className="divide-y divide-nexus-accent/5">
                {group && (
                  <tr>
                    <th
                      colSpan={4}
                      className="px-3 pt-3 pb-1 text-left text-xs font-semibold text-amber-300"
                    >
                      {modeLabel(group)}
                    </th>
                  </tr>
                )}
                {stats
                  .filter((stat) => (stat.group ?? "") === group)
                  .map((stat) => {
                    const value = craftedStatValue(stat, effects);
                    const unit = stat.unit ? ` ${stat.unit}` : "";
                    return (
                      <tr key={`${stat.group}-${stat.id}`}>
                        <td className="px-3 py-1.5">{statLabel(stat)}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums text-nexus-accent/75">
                          {number.value(stat.value)}
                          {unit}
                        </td>
                        <td
                          className={cn(
                            "whitespace-nowrap px-3 py-1.5 text-right font-mono font-semibold tabular-nums",
                            TONE_CLASS[statTone(stat, effects)],
                          )}
                        >
                          {number.value(value)}
                          {unit}
                        </td>
                        {deltaCell(
                          percentDelta(stat.value, value),
                          statTone(stat, effects),
                        )}
                      </tr>
                    );
                  })}
              </tbody>
            ))}
            {uncovered.length > 0 && (
              <tbody className="divide-y divide-nexus-accent/5">
                {stats.length > 0 && (
                  <tr>
                    <th
                      colSpan={4}
                      className="px-3 pt-3 pb-1 text-left text-xs font-semibold text-amber-300"
                    >
                      {t("otherEffects")}
                    </th>
                  </tr>
                )}
                {uncovered.map((effect) => (
                  <tr key={effect.key}>
                    <td className="px-3 py-1.5">
                      {label(effect.key, effect.label)}
                    </td>
                    <td className="px-3 py-1.5 text-right text-nexus-accent/75">—</td>
                    <td
                      className={cn(
                        "whitespace-nowrap px-3 py-1.5 text-right font-mono font-semibold tabular-nums",
                        TONE_CLASS[effectTone(effect)],
                      )}
                    >
                      {effect.mode === "additive"
                        ? `${effect.value > 0 ? "+" : ""}${effect.value}`
                        : `×${number.fixed(effect.value, 3)}`}
                    </td>
                    {deltaCell(
                      effect.mode === "additive"
                        ? null
                        : (effect.value - 1) * 100,
                      effectTone(effect),
                    )}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          <p className="border-t border-nexus-accent/10 px-3 py-2 text-xs text-nexus-accent/75">
            {uncovered.length > 0 ? `${t("noBaseValue")} ` : ""}
            {t("combineNote")}
          </p>
        </div>
      )}

      <div className="space-y-3">
        {components.map((component, index) => {
          const option =
            component.options[options[index]] ?? component.options[0];
          const min = componentMinQuality(component, options[index]);
          const quality = qualities[index];
          return (
            <div
              key={`${component.name}-${index}`}
              className="rounded-lg border border-nexus-accent/15 bg-nexus-bg/40 p-4"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold text-nexus-primary">
                  {component.name}
                </h3>
                {option && (
                  <span className="font-mono text-xs text-nexus-accent/75">
                    {number.value(option.quantity)}{" "}
                    {option.unit === "unit" ? t("units") : "SCU"}
                  </span>
                )}
              </div>
              {component.options.length > 1 ? (
                <label className="mt-1 flex items-center gap-2 text-sm">
                  <span className="text-nexus-accent/75">{t("material")}</span>
                  <select
                    value={options[index]}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setOptions((current) =>
                        current.map((value, i) => (i === index ? next : value)),
                      );
                      setQuality(
                        index,
                        Math.max(quality, componentMinQuality(component, next)),
                      );
                    }}
                    className="rounded border border-nexus-accent/25 bg-nexus-bg px-2 py-1"
                  >
                    {component.options.map((candidate, i) => (
                      <option key={`${candidate.name}-${i}`} value={i}>
                        {candidate.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="mt-1 text-sm font-medium">{option?.name}</p>
              )}

              {component.modifiers?.length ? (
                <div className="mt-3 flex items-center gap-3">
                  <span className="text-xs uppercase tracking-wide text-nexus-accent/75">
                    {t("quality")}
                  </span>
                  <input
                    type="range"
                    min={min}
                    max={QUALITY_MAX}
                    step={1}
                    value={quality}
                    onChange={(event) =>
                      setQuality(index, Number(event.target.value))
                    }
                    aria-label={t("qualityOf", { slot: component.name })}
                    className="h-2 flex-1 cursor-pointer accent-sky-400"
                  />
                  <input
                    type="number"
                    min={min}
                    max={QUALITY_MAX}
                    value={quality}
                    onChange={(event) =>
                      setQuality(index, Number(event.target.value))
                    }
                    aria-label={t("qualityOf", { slot: component.name })}
                    className="w-20 rounded border border-nexus-accent/25 bg-nexus-bg px-2 py-1 text-right font-mono tabular-nums"
                  />
                </div>
              ) : null}

              {component.modifiers?.length ? (
                <ul className="mt-3 divide-y divide-nexus-accent/5 border-t border-nexus-accent/10">
                  {component.modifiers.map((modifier) => (
                    <ModifierRow
                      key={modifier.key}
                      modifier={modifier}
                      quality={quality}
                      label={label(modifier.key, modifier.label)}
                    />
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-xs text-nexus-accent/75">{t("noEffect")}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ModifierRow({
  modifier,
  quality,
  label,
}: {
  modifier: BlueprintQualityModifier;
  quality: number;
  label: string;
}) {
  const t = useTranslations("Crafting.Blueprints.Quality");
  const number = useNumber();
  const value = modifierAt(modifier, quality);
  const additive = modifier.mode === "additive";
  const tone = deltaTone(betterWhen(modifier), additive ? value : value - 1);
  const first = modifier.segments[0];
  const last = modifier.segments[modifier.segments.length - 1];
  const range = additive
    ? modifier.segments
        .map(
          (segment) =>
            `${segment.from}–${segment.to} → ${segment.start > 0 ? "+" : ""}${segment.start}`,
        )
        .join(" · ")
    : t("rangeHint", {
        from: first.from,
        to: last.to,
        start: number.ratio(first.start),
        end: number.ratio(last.end),
      });
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span>{label}</span>
        <span className="flex items-baseline gap-3 font-mono tabular-nums">
          <span className="text-xs text-nexus-accent/75">
            {additive
              ? `${value > 0 ? "+" : ""}${value}`
              : `×${number.fixed(value, 3)}`}
          </span>
          {!additive && (
            <span className={cn("font-semibold", TONE_CLASS[tone])}>
              {Math.abs(value - 1) < 0.00005
                ? "—"
                : `${value > 1 ? "+" : ""}${number.fixed((value - 1) * 100, 2)} %`}
            </span>
          )}
        </span>
      </div>
      <p className="mt-0.5 text-xs text-nexus-accent/75">{range}</p>
    </li>
  );
}
