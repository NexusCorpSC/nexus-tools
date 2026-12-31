"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { LampIcon } from "./lamp-icon";
import { setSeasonActive } from "./actions";

/** Pied de page : éteint ou rallume l'habillage de saison. */
export function SeasonToggle({ active }: { active: boolean }) {
  const t = useTranslations("Season");
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(() => setSeasonActive(!active))}
      className="inline-flex cursor-pointer items-center gap-1.5 self-start text-nexus-accent/80 transition-colors hover:text-nexus-bright disabled:opacity-60"
    >
      <LampIcon className="size-4.5" />
      {active ? t("turnOff") : t("turnOn")}
    </button>
  );
}
