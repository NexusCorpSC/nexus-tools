import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MagnifyingGlassIcon } from "@heroicons/react/24/outline";
import { RememberListUrl } from "@/components/remember-list-url";
import { LORE_MAX_PAGE } from "@/lib/lore";
import {
  browseLorePage,
  listLoreCategoriesCached,
  listStarSystemsCached,
} from "@/lib/lore-cache";
import { ArticleCard, LoreShell, systemPath } from "./components";

type Search = { q?: string; category?: string; page?: string };

/** Un paramètre répété arrive en tableau : on n'en garde que le premier. */
function one(value: unknown): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" ? first : undefined;
}

function readSearch(raw: Record<string, unknown>): Search {
  return { q: one(raw.q), category: one(raw.category), page: one(raw.page) };
}

function pageNumber(search: Search): number {
  const page = Number(search.page ?? 1);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, unknown>>;
}): Promise<Metadata> {
  const search = readSearch(await searchParams);
  const searching = Boolean(search.q?.trim());
  return {
    title: "Lore",
    description:
      "La Galactapedia et la starmap de RSI : l'histoire, les peuples, les sociétés et les systèmes de Star Citizen.",
    // Les pages d'une catégorie sont des listes à part entière ; les
    // résultats d'une recherche ne le sont pas, et renvoient à la liste.
    // `robots.txt` écarte déjà les recherches ; le `noindex` vaut pour les
    // robots qui n'en lisent pas les motifs.
    alternates: {
      canonical: searching
        ? "/lore"
        : href({ category: search.category }, pageNumber(search)),
    },
    ...(searching && { robots: { index: false, follow: true } }),
    openGraph: {
      title: "Lore — Nexus Tools",
      description: "La Galactapedia et la starmap de Star Citizen.",
      url: "https://tools.services.nexus/lore",
    },
  };
}

function href(search: Search, page: number): string {
  const params = new URLSearchParams();
  if (search.q) params.set("q", search.q);
  if (search.category) params.set("category", search.category);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/lore?${query}` : "/lore";
}

export default async function LorePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, unknown>>;
}) {
  const t = await getTranslations("Lore");
  const search = readSearch(await searchParams);
  const query = search.q?.trim().slice(0, 100) || undefined;
  const category = search.category || undefined;
  const browsing = !query && !category;
  const number = pageNumber(search);
  // Rien à lire au-delà de la borne, ni pour une catégorie qui n'existe pas :
  // l'adresse en accepte n'importe laquelle, et chacune ferait une page vide
  // de plus à indexer, lue en base à chaque passage.
  if (number > LORE_MAX_PAGE) notFound();
  const categories = await listLoreCategoriesCached();
  if (category && !categories.some((entry) => entry.name === category)) {
    notFound();
  }
  const [page, systems] = await Promise.all([
    browseLorePage({ query, category, page: number }),
    browsing ? listStarSystemsCached() : Promise.resolve([]),
  ]);
  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
  // Une page au-delà de la dernière n'existe pas : sans cette borne, un robot
  // peut numéroter les pages sans fin, chacune coûtant une lecture en base.
  if (page.page > pages) notFound();

  return (
    <LoreShell>
      <RememberListUrl />
      <div>
        <h1 className="mb-1 text-2xl font-bold">{t("title")}</h1>
        <p className="text-nexus">{t("header")}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t("englishNote")}</p>
      </div>

      <form action="/lore" className="flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            name="q"
            defaultValue={query}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="h-9 w-full rounded-md border border-input bg-transparent pl-9 pr-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>
        <select
          name="category"
          aria-label={t("category")}
          defaultValue={category ?? ""}
          className="h-9 rounded-md border border-input bg-nexus-shade-17 px-3 text-sm"
        >
          <option value="">{t("allCategories")}</option>
          {categories.map((entry) => (
            <option key={entry.name} value={entry.name}>
              {entry.name} ({entry.count})
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="h-9 rounded-md bg-nexus-tint-48 px-4 text-sm font-medium text-white hover:bg-nexus-tint-52/85"
        >
          {t("searchButton")}
        </button>
      </form>

      <p className="text-sm text-muted-foreground">
        {t("resultsCount", { count: page.total })}
      </p>

      {page.results.length === 0 ? (
        <div className="py-12 text-center text-muted-foreground">
          {t("noResults")}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {page.results.map((article) => (
            <ArticleCard key={article.id} article={article} />
          ))}
        </div>
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-center gap-3 text-sm">
          {page.page > 1 && (
            <Link
              href={href(search, page.page - 1)}
              className="rounded-md border border-nexus-accent/20 px-3 py-1 hover:bg-nexus-shade-27"
            >
              {t("previous")}
            </Link>
          )}
          <span className="text-muted-foreground">
            {t("pageOf", { page: page.page, pages })}
          </span>
          {page.page < pages && (
            <Link
              href={href(search, page.page + 1)}
              className="rounded-md border border-nexus-accent/20 px-3 py-1 hover:bg-nexus-shade-27"
            >
              {t("next")}
            </Link>
          )}
        </nav>
      )}

      {browsing && systems.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">{t("systemsTitle")}</h2>
          <p className="text-sm text-nexus">
            {t("systemsHeader", { count: systems.length })}
          </p>
          <div className="flex flex-wrap gap-2">
            {systems.map((system) => (
              <Link
                key={system.code}
                href={systemPath(system.code)}
                title={[
                  system.affiliations.join("/"),
                  system.status === "P"
                    ? t("statusP")
                    : system.status === "M"
                      ? t("statusM")
                      : t("statusN"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className={
                  "rounded-lg border px-2.5 py-1 text-sm transition-colors hover:border-nexus-accent/40 hover:bg-nexus-shade-27 " +
                  (system.status === "P"
                    ? "border-nexus-accent/20 bg-nexus-shade-17/60"
                    : "border-dashed border-nexus-accent/15 text-muted-foreground")
                }
              >
                {system.name}
              </Link>
            ))}
          </div>
        </section>
      )}
    </LoreShell>
  );
}
