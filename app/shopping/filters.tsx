"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { FILTER_KEYS } from "./filter-keys";
import { LayoutGrid } from "lucide-react";
import { FAMILY_ICON, IconTile } from "@/app/shopping/ui";
import { listingFamily, type ListingFamily } from "@/lib/listing-categories";

const SELECT =
  "h-9 rounded-md border border-nexus-accent/30 bg-nexus-bg/60 px-2 text-sm text-nexus-fg";
const CHIP =
  "inline-flex h-8 items-center rounded-full border px-3 text-sm whitespace-nowrap transition-colors";
const CHIP_ON = "border-nexus-bright bg-nexus-bright font-semibold text-nexus-abyss";
const CHIP_OFF = "border-nexus-accent/20 text-nexus-fg hover:border-nexus-accent/50";
const EYEBROW =
  "text-xs font-semibold tracking-wider text-nexus-accent/80 uppercase";

/**
 * Les filtres vivent dans l'adresse : la page serveur les relit, et un
 * retour depuis une fiche retrouve la liste telle qu'elle était.
 */
function useFilterUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  function apply(values: Record<string, string>) {
    // L'adresse du moment, pas celle du rendu : une recherche en attente ne
    // doit pas effacer un filtre choisi entre-temps.
    const params = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(values)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    // Un filtre qui change ramène à la première page.
    params.delete("page");
    const search = params.toString();
    startTransition(() => {
      router.replace(search ? `${pathname}?${search}` : pathname, {
        scroll: false,
      });
    });
  }

  return { searchParams, apply, isPending };
}

/** La recherche et le tri, au-dessus de la liste. */
export function ListingSearchBar() {
  const t = useTranslations("Shopping");
  const { searchParams, apply, isPending } = useFilterUrl();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");

  // La recherche part après une courte pause dans la frappe.
  useEffect(() => {
    if ((searchParams.get("q") ?? "") === query.trim()) return;
    const timer = setTimeout(() => apply({ q: query.trim() }), 300);
    return () => clearTimeout(timer);
    // `apply` change à chaque rendu ; seule la frappe doit relancer l'attente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 transition-opacity",
        isPending && "opacity-70",
      )}
    >
      <div className="relative min-w-[220px] flex-[1_1_280px]">
        <MagnifyingGlassIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-nexus-accent/75"
        />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          className="pl-8"
        />
      </div>
      <select
        aria-label={t("sortLabel")}
        className={SELECT}
        value={searchParams.get("sort") ?? ""}
        onChange={(event) => apply({ sort: event.target.value })}
      >
        <option value="">{t("sorts.recent")}</option>
        <option value="priceAsc">{t("sorts.priceAsc")}</option>
        <option value="priceDesc">{t("sorts.priceDesc")}</option>
      </select>
    </div>
  );
}

/**
 * Une tuile à icône par catégorie en stock, avec son nombre d'annonces, plus
 * « Tout » et les services. Défile sur mobile, se range en lignes ailleurs.
 */
export function CategoryTiles({
  categories,
  services,
  total,
}: {
  categories: { category: string; count: number }[];
  services: number;
  total: number;
}) {
  const t = useTranslations("Shopping");
  const { searchParams, apply } = useFilterUrl();
  const category = searchParams.get("category") ?? "";
  const onlyServices = searchParams.get("type") === "SERVICE";

  const tiles: {
    key: string;
    label: string;
    count: number;
    family: ListingFamily | "all";
    on: boolean;
    values: Record<string, string>;
  }[] = [
    {
      key: "all",
      label: t("allCategories"),
      count: total,
      family: "all",
      on: !category && !onlyServices,
      values: { category: "", type: "" },
    },
    ...categories.map((entry) => ({
      key: entry.category,
      label: entry.category,
      count: entry.count,
      family: listingFamily({ category: entry.category }),
      on: category === entry.category,
      values: { category: entry.category, type: "" },
    })),
  ];
  if (services > 0 || onlyServices) {
    tiles.push({
      key: "services",
      label: t("types.SERVICE"),
      count: services,
      family: "service",
      on: onlyServices,
      values: { category: "", type: "SERVICE" },
    });
  }

  return (
    <div
      role="group"
      aria-label={t("filterCategory")}
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
    >
      {tiles.map((tile) => (
        <button
          key={tile.key}
          type="button"
          aria-pressed={tile.on}
          className={cn(
            "flex shrink-0 items-center gap-2.5 rounded-xl border py-2 pr-4 pl-2 text-left transition-colors",
            tile.on
              ? "border-nexus-bright/70 bg-nexus-bright/8"
              : "border-nexus-accent/15 bg-nexus-panel/55 hover:border-nexus-accent/45",
          )}
          onClick={() => apply(tile.values)}
        >
          <IconTile
            icon={tile.family === "all" ? LayoutGrid : FAMILY_ICON[tile.family]}
            className="size-8"
          />
          <span>
            <span className="block text-sm font-semibold text-nexus-fg">
              {tile.label}
            </span>
            <span className="block font-mono text-xs text-nexus-accent/75">
              {tile.count}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** La colonne de filtres : disponibilité, lieu de remise, prix, taille. */
export function FacetSidebar({
  systems,
  sizes,
}: {
  systems: string[];
  sizes: number[];
}) {
  const t = useTranslations("Shopping");
  const { searchParams, apply, isPending } = useFilterUrl();
  const [min, setMin] = useState(searchParams.get("min") ?? "");
  const [max, setMax] = useState(searchParams.get("max") ?? "");

  const inStockOnly = searchParams.get("stock") !== "all";
  const directOnly = searchParams.get("type") === "OBJECT";
  const chosenSystems = (searchParams.get("system") ?? "")
    .split(",")
    .filter(Boolean);
  const size = searchParams.get("size") ?? "";
  const filtered = FILTER_KEYS.some(
    (key) => key !== "sort" && key !== "q" && searchParams.get(key),
  );

  function toggleSystem(system: string) {
    const next = chosenSystems.includes(system)
      ? chosenSystems.filter((entry) => entry !== system)
      : [...chosenSystems, system];
    apply({ system: next.join(",") });
  }

  return (
    <div
      className={cn(
        "space-y-5 text-sm transition-opacity",
        isPending && "opacity-70",
      )}
    >
      <fieldset className="space-y-2">
        <legend className={cn(EYEBROW, "mb-2")}>
          {t("facetAvailability")}
        </legend>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={() => apply({ stock: inStockOnly ? "all" : "" })}
          />
          {t("inStockOnly")}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={directOnly}
            onChange={() => apply({ type: directOnly ? "" : "OBJECT" })}
          />
          {t("directOnly")}
        </label>
      </fieldset>

      {systems.length > 0 && (
        <fieldset className="space-y-2">
          <legend className={cn(EYEBROW, "mb-2")}>{t("facetPickup")}</legend>
          {systems.map((system) => (
            <label key={system} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={chosenSystems.includes(system)}
                onChange={() => toggleSystem(system)}
              />
              {system}
            </label>
          ))}
        </fieldset>
      )}

      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          apply({ min: min.trim(), max: max.trim() });
        }}
      >
        <p className={EYEBROW}>{t("facetPrice")}</p>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={min}
            onChange={(event) => setMin(event.target.value)}
            onBlur={() => apply({ min: min.trim() })}
            placeholder={t("priceMin")}
            aria-label={t("priceMin")}
            className="h-9"
          />
          <Input
            type="number"
            min={0}
            inputMode="numeric"
            value={max}
            onChange={(event) => setMax(event.target.value)}
            onBlur={() => apply({ max: max.trim() })}
            placeholder={t("priceMax")}
            aria-label={t("priceMax")}
            className="h-9"
          />
        </div>
      </form>

      {sizes.length > 0 && (
        <div className="space-y-2">
          <p className={EYEBROW}>{t("facetSize")}</p>
          <div className="flex flex-wrap gap-1.5">
            {sizes.map((entry) => {
              const on = size === String(entry);
              return (
                <button
                  key={entry}
                  type="button"
                  aria-pressed={on}
                  className={cn(
                    CHIP,
                    "h-7 px-2.5 font-mono",
                    on ? CHIP_ON : CHIP_OFF,
                  )}
                  onClick={() => apply({ size: on ? "" : String(entry) })}
                >
                  S{entry}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {filtered && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setMin("");
            setMax("");
            apply(
              Object.fromEntries(
                FILTER_KEYS.filter((key) => key !== "sort" && key !== "q").map(
                  (key) => [key, ""],
                ),
              ),
            );
          }}
        >
          {t("resetFilters")}
        </Button>
      )}
    </div>
  );
}
