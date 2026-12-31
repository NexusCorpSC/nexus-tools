"use client";

import { useTranslations } from "next-intl";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

/** Une couche de la carte, avec ses groupes à masquer un par un. */
export type MapLayer = {
  key: string;
  label: string;
  color: string;
  shown: boolean;
  onToggle: (shown: boolean) => void;
  groups?: {
    key: string;
    label: string;
    color?: string;
    shown: boolean;
    onToggle: () => void;
  }[];
};

/**
 * Ce que la carte montre, réuni sous un bouton : la barre ne s'allonge plus
 * avec chaque collection de marqueurs. Le bouton dit combien de couches sont
 * masquées, pour qu'un lieu absent s'explique.
 */
export function LayersMenu({ layers }: { layers: MapLayer[] }) {
  const t = useTranslations("StarMap.layers");
  const off = layers.reduce(
    (sum, layer) =>
      sum +
      (layer.shown
        ? (layer.groups?.filter((group) => !group.shown).length ?? 0)
        : 1),
    0,
  );
  return (
    <Popover>
      <PopoverTrigger className="flex items-center gap-1.5 rounded-md border border-nexus-accent/25 px-2.5 py-1 text-[12.5px] font-medium text-nexus-fg hover:bg-nexus-accent/10 data-[state=open]:bg-nexus-accent/15">
        {t("title")}
        {off > 0 && (
          <span className="font-mono text-[11px] text-[#ffc76a]">
            {t("hidden", { count: off })}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="grid w-64 gap-2.5 border-nexus-accent/25 bg-nexus-shade-11/95 p-3 text-nexus-fg"
      >
        {layers.map((layer) => (
          <div key={layer.key} className="grid gap-1.5">
            <label
              className="flex cursor-pointer items-center gap-2 text-[13px]"
              style={{ color: layer.color }}
            >
              <input
                type="checkbox"
                checked={layer.shown}
                onChange={(event) => layer.onToggle(event.target.checked)}
                className="size-3.5"
                style={{ accentColor: layer.color }}
              />
              {layer.label}
            </label>
            {layer.shown && layer.groups && layer.groups.length > 0 && (
              <div
                role="group"
                aria-label={layer.label}
                className="flex flex-wrap gap-1 pl-5.5"
              >
                {layer.groups.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    aria-pressed={group.shown}
                    onClick={group.onToggle}
                    className="flex max-w-full items-center gap-1.5 rounded-full border border-nexus-accent/20 px-2 py-0.5 text-[11.5px] aria-[pressed=false]:text-nexus-tint-64 aria-[pressed=false]:line-through"
                  >
                    {group.color && (
                      <i
                        aria-hidden
                        className="size-2 shrink-0 rounded-full"
                        style={{
                          background: group.color,
                          opacity: group.shown ? 1 : 0.4,
                        }}
                      />
                    )}
                    <span className="truncate">{group.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
