"use client";

import { useTranslations } from "next-intl";
import { LampIcon } from "./lamp-icon";
import { useNewYearClock } from "./use-new-year-clock";
import { YearDials } from "./year-dials";

const pad = (value: number) => String(value).padStart(2, "0");

/** Le haut de l'accueil au nouvel an : l'année, puis les vœux à minuit. */
export function NewYearHero({ now, title }: { now: number; title: string }) {
  const t = useTranslations("Season");
  const { year, begun, left } = useNewYearClock(now);

  return (
    <>
      <YearDials
        year={year}
        begun={begun}
        className="mb-8 justify-center gap-2.5 sm:gap-3.5 [&>svg]:w-[17vw] [&>svg]:max-w-[110px]"
      />
      {left && (
        <p
          role="timer"
          className="season-display mb-8 flex items-center justify-center gap-2.5 text-[15px] tabular-nums text-(--season-flame)"
        >
          <LampIcon className="size-5" />
          {t("countdown", {
            year: String(year + 1),
            hours: pad(left.hours),
            minutes: pad(left.minutes),
            seconds: pad(left.seconds),
          })}
        </p>
      )}
      <h1 className="text-5xl font-bold tracking-tight text-nexus-fg sm:text-6xl lg:text-7xl">
        {begun ? t("happyNewYear", { year: String(year) }) : title}
      </h1>
    </>
  );
}
