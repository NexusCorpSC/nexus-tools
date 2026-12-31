"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { LaidOutPlace } from "@/lib/star-map-layout";
import { PlaceMarker } from "./place-marker";

const MAX_RESULTS = 12;

/** Sans accents ni casse, les apostrophes et tirets lus comme des espaces. */
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** À nom égal, le plus grand d'abord : une planète avant un avant-poste. */
const TYPE_RANK = ["star", "planet", "moon", "city", "station", "region"];
const rankOf = (place: LaidOutPlace) => {
  if (place.marker || place.private) return 0;
  const rank = TYPE_RANK.indexOf(place.type);
  return rank < 0 ? TYPE_RANK.length : rank;
};

/**
 * Trouver un lieu, une région ou un de ses marqueurs par son nom, et y aller.
 * La touche « / » y mène depuis la carte. Parcourir les résultats désigne
 * chacun sur la carte.
 */
export function StarMapSearch({
  places,
  onPick,
  onPreview,
}: {
  places: Map<string, LaidOutPlace>;
  onPick: (slug: string) => void;
  onPreview: (slug: string | null) => void;
}) {
  const t = useTranslations("StarMap.search");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const index = useMemo(
    () =>
      [...places.values()]
        .filter((place) => place.system)
        .map((place) => ({ place, name: normalize(place.name) })),
    [places],
  );
  const { results, total } = useMemo(() => {
    const words = normalize(query).split(" ").filter(Boolean);
    if (words.length === 0) return { results: [], total: 0 };
    const whole = words.join(" ");
    const found = index
      .filter(({ name }) => words.every((word) => name.includes(word)))
      .map(({ place, name }) => ({
        place,
        score:
          (name === whole ? 0 : name.startsWith(whole) ? 10 : 20) +
          rankOf(place),
      }))
      .sort(
        (a, b) => a.score - b.score || a.place.name.localeCompare(b.place.name),
      );
    return {
      results: found.slice(0, MAX_RESULTS).map(({ place }) => place),
      total: found.length,
    };
  }, [index, query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const move = (next: number) => {
    setActive(next);
    onPreview(results[next]?.slug ?? null);
  };
  const close = () => {
    setOpen(false);
    onPreview(null);
  };
  const pick = (place: LaidOutPlace) => {
    setQuery("");
    setActive(0);
    close();
    input.current?.blur();
    onPick(place.slug);
  };

  /** Où il se trouve, du plus proche au plus lointain. */
  const whereIs = (place: LaidOutPlace) => {
    const names: string[] = [];
    let current = places.get(place.parentSlug ?? "");
    while (current && names.length < 3) {
      names.push(current.name);
      current = places.get(current.parentSlug ?? "");
    }
    return names.join(" · ");
  };

  const listed = open && query.trim() !== "";
  return (
    <div className="relative">
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded={listed}
        aria-controls={`${id}-list`}
        aria-activedescendant={
          listed && results[active] ? `${id}-${active}` : undefined
        }
        aria-label={t("label")}
        placeholder={t("placeholder")}
        autoComplete="off"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(true);
          onPreview(null);
        }}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            // Fermer la recherche, pas quitter le lieu regardé.
            event.stopPropagation();
            event.nativeEvent.stopImmediatePropagation();
            setQuery("");
            close();
            input.current?.blur();
          } else if (event.key === "Enter" && results[active]) {
            event.preventDefault();
            pick(results[active]);
          } else if (event.key === "ArrowDown" && results.length) {
            event.preventDefault();
            move((active + 1) % results.length);
          } else if (event.key === "ArrowUp" && results.length) {
            event.preventDefault();
            move((active - 1 + results.length) % results.length);
          }
        }}
        className="h-8 w-full rounded-md border border-nexus-accent/20 bg-nexus-shade-11/70 px-2.5 text-[13px] text-nexus-fg placeholder:text-nexus-tint-64 focus:border-nexus-accent/60 focus:ring-0 focus:outline-none"
      />
      {listed && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-[50vh] overflow-y-auto overscroll-contain rounded-lg border border-nexus-accent/25 bg-nexus-shade-11/95 p-1 shadow-xl">
          <ul id={`${id}-list`} role="listbox" aria-label={t("label")}>
            {results.map((place, position) => (
              <li
                key={place.slug}
                id={`${id}-${position}`}
                role="option"
                aria-selected={position === active}
                // Avant le `blur` du champ, qui refermerait la liste.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => pick(place)}
                onPointerEnter={() => move(position)}
                className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 aria-selected:bg-nexus-accent/15"
              >
                <PlaceMarker place={place} />
                <span className="grid min-w-0">
                  <span className="truncate text-[13.5px]">{place.name}</span>
                  <span className="truncate text-[11.5px] text-nexus-muted">
                    {whereIs(place)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {(results.length === 0 || total > results.length) && (
            <p className="px-2 py-1.5 text-xs text-nexus-muted">
              {results.length === 0
                ? t("none")
                : t("more", { count: total - results.length })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Le clavier appartient au champ où l'on écrit, pas à la carte. */
export function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}
