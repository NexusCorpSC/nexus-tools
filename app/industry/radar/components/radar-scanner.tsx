"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { useUrlFilters } from "@/lib/list-url";
import {
  RADAR_CATEGORIES,
  RADAR_CONTEXTS,
  identifyRadarSignature,
  parseRadarReading,
  type RadarContext,
  type RadarMatch,
  type RadarSignature,
} from "@/lib/radar";

function MatchRow({
  match,
  format,
}: {
  match: RadarMatch;
  format: (value: number) => string;
}) {
  const t = useTranslations("Radar");
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate font-medium text-nexus-bright">
          {match.signature.name}
        </p>
        <p className="text-xs text-nexus-accent/75">
          {t(`categories.${match.signature.category}`)} ·{" "}
          {t("base", { value: format(match.signature.value) })}
          {!match.exact &&
            ` · ${t("difference", {
              value: `${match.difference > 0 ? "+" : ""}${format(match.difference)}`,
            })}`}
        </p>
      </div>
      <span className="shrink-0 rounded-md bg-nexus-accent/10 px-2 py-1 font-mono text-sm text-nexus-bright">
        {t("count", { count: match.count })}
      </span>
    </li>
  );
}

function ContextPicker({
  value,
  onChange,
}: {
  value: RadarContext;
  onChange: (context: RadarContext) => void;
}) {
  const t = useTranslations("Radar");
  return (
    <div className="space-y-1">
      <span className="text-sm font-medium text-nexus-bright">
        {t("contextLabel")}
      </span>
      <div
        role="radiogroup"
        aria-label={t("contextLabel")}
        className="flex flex-wrap gap-1"
      >
        {RADAR_CONTEXTS.map((context) => (
          <button
            key={context}
            type="button"
            role="radio"
            aria-checked={value === context}
            onClick={() => onChange(context)}
            className={`rounded-md border px-3 py-1 text-sm transition-colors ${
              value === context
                ? "border-nexus-accent/60 bg-nexus-accent/20 text-nexus-white"
                : "border-nexus-accent/15 text-nexus-accent/80 hover:bg-nexus-accent/10"
            }`}
          >
            {t(`contexts.${context}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function RadarScanner({
  signatures,
  initialContext,
}: {
  signatures: RadarSignature[];
  initialContext: RadarContext;
}) {
  const t = useTranslations("Radar");
  const locale = useLocale();
  const [text, setText] = useState("");
  const [context, setContext] = useState<RadarContext>(initialContext);

  useUrlFilters({ context: context === "all" ? null : context });

  const format = useMemo(() => {
    const formatter = new Intl.NumberFormat(locale);
    return (value: number) => formatter.format(value);
  }, [locale]);

  const reading = parseRadarReading(text);
  const result =
    reading === null
      ? null
      : identifyRadarSignature(reading, signatures, { context });

  const grouped = RADAR_CATEGORIES.map((category) => ({
    category,
    signatures: signatures.filter(
      (signature) => signature.category === category,
    ),
  })).filter((group) => group.signatures.length > 0);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="space-y-3">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-nexus-bright">
            {t("inputLabel")}
          </span>
          <Input
            value={text}
            onChange={(event) => setText(event.target.value)}
            inputMode="numeric"
            placeholder="12 680"
            className="h-12 font-mono text-2xl"
            autoFocus
          />
        </label>

        <ContextPicker value={context} onChange={setContext} />

        {text.trim() !== "" && reading === null && (
          <p className="text-sm text-amber-300">{t("invalid")}</p>
        )}

        {result && result.matches.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-nexus-bright">
              {t("matches", { value: format(result.value) })}
            </h2>
            <ul className="divide-y divide-nexus-accent/10 rounded-lg border border-nexus-accent/15">
              {result.matches.map((match) => (
                <MatchRow
                  key={match.signature.id}
                  match={match}
                  format={format}
                />
              ))}
            </ul>
          </div>
        )}

        {result && result.matches.length === 0 && (
          <div className="space-y-2">
            <p className="text-sm text-nexus-accent/80">{t("noMatch")}</p>
            {result.approximate.length > 0 && (
              <>
                <h2 className="text-lg font-semibold text-nexus-bright">
                  {t("approximate")}
                </h2>
                <ul className="divide-y divide-nexus-accent/10 rounded-lg border border-nexus-accent/15">
                  {result.approximate.map((match) => (
                    <MatchRow
                      key={match.signature.id}
                      match={match}
                      format={format}
                    />
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        <p className="text-xs text-nexus-accent/75">{t("howItWorks")}</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-nexus-bright">
          {t("reference")}
        </h2>
        {grouped.map((group) => (
          <div key={group.category} className="space-y-1">
            <h3 className="text-sm font-semibold text-nexus-accent">
              {t(`categories.${group.category}`)}
            </h3>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm sm:grid-cols-3">
              {group.signatures.map((signature) => (
                <li
                  key={signature.id}
                  className="flex justify-between gap-2 text-nexus-white/80"
                >
                  <span className="truncate">{signature.name}</span>
                  <span className="font-mono text-nexus-bright">
                    {format(signature.value)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
