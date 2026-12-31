import {
  getCategoryCounts,
  getListingFacets,
  getShopSummaries,
  LISTING_SORTS,
  type ListingFilters as Filters,
  searchListings,
} from "@/lib/shop-items";
import { Suspense } from "react";
import {
  CategoryTiles,
  FacetSidebar,
  ListingSearchBar,
} from "@/app/shopping/filters";
import { headers } from "next/headers";
import { ObjectId } from "bson";
import { auth } from "@/lib/auth";
import { countOpenOrdersForUser } from "@/lib/shop-orders";
import Link from "next/link";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { RememberListUrl } from "@/components/remember-list-url";
import {
  GLASS_CARD,
  ListingCard,
  MUTED,
  PAGE_SHELL,
  PagePill,
  ShopCard,
  stockTag,
} from "@/app/shopping/ui";
import GlowBackground from "@/components/glow-background";
import { listingFamily } from "@/lib/listing-categories";
import { getShopTrust } from "@/lib/shop-trust";
import { trustTexts } from "@/app/shopping/trust";
import { cn } from "@/lib/utils";
import { syncAllLinkedListingsThrottled } from "@/lib/shop-stock";
import { FILTER_KEYS } from "@/app/shopping/filter-keys";

export const metadata: Metadata = {
  title: "Marketplace",
  description:
    "Achetez et vendez des objets, vaisseaux et services Star Citizen sur le Marketplace Nexus Tools. Parcourez les dernières annonces et les boutiques disponibles.",
  openGraph: {
    title: "Marketplace — Nexus Tools",
    description:
      "Achetez et vendez des objets et services Star Citizen sur le Marketplace communautaire.",
    url: "https://tools.services.nexus/shopping",
  },
};

const PAGE_SIZE = 12;

function readNumber(value: string | undefined) {
  if (value === undefined) return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

export default async function ShoppingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("Shopping");
  const format = await getFormatter();

  const params = await searchParams;
  const read = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
  };
  const page = Math.max(1, parseInt(read("page") ?? "1", 10) || 1);
  const type = read("type");
  const sort = read("sort");
  const filters: Filters = {
    query: read("q"),
    type: type === "OBJECT" || type === "SERVICE" ? type : undefined,
    category: read("category"),
    systems: read("system")?.split(",").filter(Boolean),
    minPrice: readNumber(read("min")),
    maxPrice: readNumber(read("max")),
    size: readNumber(read("size")),
    includeSoldOut: read("stock") === "all",
    sort: LISTING_SORTS.find((entry) => entry === sort),
  };
  const filtered = FILTER_KEYS.some((key) => key !== "sort" && read(key));

  const session = await auth.api.getSession({ headers: await headers() });
  // Les annonces reliées à un lot d'inventaire reprennent son état récent.
  await syncAllLinkedListingsThrottled();
  const [{ items, total, shopCount }, facets, counts, shops, openOrders] =
    await Promise.all([
      searchListings(filters, {
        offset: (page - 1) * PAGE_SIZE,
        limit: PAGE_SIZE,
      }),
      getListingFacets(),
      getCategoryCounts(),
      getShopSummaries(8),
      session?.user?.id
        ? countOpenOrdersForUser(new ObjectId(session.user.id))
        : 0,
    ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const [trustByShop, texts] = await Promise.all([
    getShopTrust(shops.map((shop) => shop.id)),
    trustTexts(),
  ]);

  /** L'adresse d'une autre page de résultats, filtres conservés. */
  const pageHref = (target: number) => {
    const search = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = read(key);
      if (value) search.set(key, value);
    }
    if (target > 1) search.set("page", String(target));
    const query = search.toString();
    return query ? `/shopping?${query}` : "/shopping";
  };

  return (
    <div className="relative overflow-hidden">
      <GlowBackground />
      <div className={PAGE_SHELL}>
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/">{t("home")}</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{t("title")}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <RememberListUrl />

        <header className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl space-y-3">
              <PagePill>{t("heroPill")}</PagePill>
              <h1 className="text-3xl font-bold tracking-tight text-nexus-fg sm:text-4xl">
                {t("heroTitle")}
              </h1>
              <p className={cn("text-sm sm:text-base", MUTED)}>
                {t("resultsCount", { count: total, shops: shopCount })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="/shopping/my-orders">
                  {t("myOrders")}
                  {openOrders > 0 && (
                    <span className="rounded-full bg-nexus-accent/15 px-1.5 font-mono text-xs">
                      {openOrders}
                    </span>
                  )}
                </Link>
              </Button>
              <Button asChild>
                <Link href="/shopping/sell">{t("ctaSellButton")}</Link>
              </Button>
            </div>
          </div>
          <Suspense fallback={null}>
            <ListingSearchBar />
            <CategoryTiles
              categories={counts.categories}
              services={counts.services}
              total={counts.total}
            />
          </Suspense>
        </header>

        <section className="grid gap-6 lg:grid-cols-[200px_1fr]">
          <h2 className="sr-only">{t("latestTitle")}</h2>
          <aside aria-label={t("filtersLabel")}>
            {/* Sur mobile, les filtres se replient pour laisser voir les annonces. */}
            <details className="group rounded-xl border border-nexus-accent/15 bg-nexus-panel/60 lg:hidden">
              <summary className="flex cursor-pointer items-center justify-between px-4 py-2.5 text-sm font-semibold text-nexus-fg">
                {t("filtersLabel")}
                <span
                  aria-hidden="true"
                  className="transition-transform group-open:rotate-180"
                >
                  ▾
                </span>
              </summary>
              <div className="px-4 pb-4">
                <Suspense fallback={null}>
                  <FacetSidebar systems={facets.systems} sizes={facets.sizes} />
                </Suspense>
              </div>
            </details>
            <div className="hidden lg:block">
              <Suspense fallback={null}>
                <FacetSidebar systems={facets.systems} sizes={facets.sizes} />
              </Suspense>
            </div>
          </aside>

          <div className="min-w-0 space-y-4">
            {items.length === 0 ? (
              <p className={cn(GLASS_CARD, "p-6", MUTED)}>
                {filtered ? t("noResults") : t("noItems")}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((item) => {
                  const tag = stockTag(item.type, item.available ?? 0);
                  const family = listingFamily(item);
                  const details =
                    item.type === "SERVICE"
                      ? []
                      : [item.category, item.manufacturer].filter(Boolean);
                  const caption = [
                    t(`families.${family}`),
                    item.type !== "SERVICE" &&
                      item.size !== undefined &&
                      `S${item.size}`,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <ListingCard
                      key={item.id}
                      href={`/shopping/i/${item.id}`}
                      name={item.name}
                      image={item.image}
                      family={family}
                      caption={caption}
                      details={details.join(" · ") || undefined}
                      location={
                        item.location &&
                        [item.location.name, item.location.system]
                          .filter(Boolean)
                          .join(" · ")
                      }
                      price={`${format.number(Number(item.price))} aUEC`}
                      tag={{
                        tone: tag.tone,
                        label: t(`stockTags.${tag.key}`, { count: tag.count }),
                      }}
                      shop={{
                        href: `/shops/${item.shop.id}`,
                        name: item.shop.name,
                        logo: item.shop.logo,
                      }}
                    />
                  );
                })}
              </div>
            )}

            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={cn("text-sm", MUTED)}>
                  {t("pageInfo", { page, totalPages })}
                </span>
                <div className="flex gap-2">
                  {page > 1 && (
                    <Button asChild variant="ghost" size="sm">
                      <Link href={pageHref(page - 1)}>{t("prev")}</Link>
                    </Button>
                  )}
                  {page < totalPages && (
                    <Button asChild variant="outline" size="sm">
                      <Link href={pageHref(page + 1)}>{t("next")}</Link>
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-nexus-fg">{t("shops")}</h2>
            <Link
              prefetch={false}
              rel="nofollow"
              href="/shops/new"
              className="text-sm text-nexus-bright hover:underline"
            >
              {t("openShop")}
            </Link>
          </div>
          {shops.length === 0 ? (
            <p className={MUTED}>{t("noShops")}</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {shops.map((shop) => (
                <ShopCard
                  key={shop.id}
                  href={`/shops/${shop.id}`}
                  name={shop.name}
                  logo={shop.logo}
                  meta={[
                    t("itemsCount", { count: shop.itemCount }),
                    texts.summary(trustByShop.get(shop.id) ?? { delivered: 0 }),
                    shop.system,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
