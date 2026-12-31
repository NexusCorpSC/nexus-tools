import {
  countShopItems,
  getShop,
  getShopItemsOfShop,
  isUserSellerOfShop,
} from "@/lib/shop-items";
import { ObjectId } from "bson";
import { ReportMenu } from "@/components/report-menu";
import Link from "next/link";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ShopButtons } from "@/app/shops/[shopId]/components";
import { MarkdownContent } from "@/components/markdown-content";
import { PlaceOrderForm } from "@/app/shops/[shopId]/order-components";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { ListLink } from "@/components/list-link";
import { RememberListUrl } from "@/components/remember-list-url";
import {
  GLASS_CARD,
  IconTile,
  ListingCard,
  MUTED,
  PAGE_SHELL,
  ShopLogo,
  stockTag,
} from "@/app/shopping/ui";
import GlowBackground from "@/components/glow-background";
import { MessageSquare } from "lucide-react";
import { getShopTrust } from "@/lib/shop-trust";
import { trustTexts } from "@/app/shopping/trust";

import { listingFamily } from "@/lib/listing-categories";
import { cn } from "@/lib/utils";

const SHOP_TABS = ["items", "services", "about"] as const;
type ShopTab = (typeof SHOP_TABS)[number];

export async function generateMetadata({
  params,
}: {
  params: Promise<{ shopId: string }>;
}): Promise<Metadata> {
  const shopId = (await params).shopId;
  const shop = await getShop(shopId);

  if (!shop || shop.reportHidden) {
    return { title: "Boutique introuvable", robots: { index: false } };
  }

  const description = shop.description
    ? shop.description.replace(/[#*_[\]]/g, "").slice(0, 160)
    : `Découvrez la boutique ${shop.name} sur le Marketplace Nexus Tools.`;

  return {
    title: shop.name,
    description,
    alternates: { canonical: `/shops/${shop.id}` },
    openGraph: {
      title: `${shop.name} — Marketplace Nexus Tools`,
      description,
      url: `https://tools.services.nexus/shops/${shopId}`,
    },
  };
}

const PAGE_SIZE = 24;

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ shopId: string }>;
  searchParams: Promise<{ page?: string; tab?: string }>;
}) {
  const t = await getTranslations("ShopDetails");
  const tShopping = await getTranslations("Shopping");
  const format = await getFormatter();
  const shopId = (await params).shopId;
  const { page: pageStr, tab: tabParam } = await searchParams;
  const tab: ShopTab = SHOP_TABS.find((entry) => entry === tabParam) ?? "items";
  const page = Math.max(1, parseInt(pageStr ?? "1", 10) || 1);
  const [shop, session] = await Promise.all([
    getShop(shopId),
    auth.api.getSession({ headers: await headers() }),
  ]);

  const isSeller =
    !!shop &&
    !!session?.user?.id &&
    (await isUserSellerOfShop(shop.id, new ObjectId(session.user.id)));

  // Un magasin masqué par la modération n'existe plus que pour ses vendeurs.
  if (!shop || (shop.reportHidden && !isSeller)) {
    return (
      <div className={PAGE_SHELL}>
        <h1 className="text-2xl font-bold">{t("notFound")}</h1>
      </div>
    );
  }

  const type =
    tab === "services" ? "SERVICE" : tab === "items" ? "OBJECT" : undefined;
  const [shopItems, objects, services, trustByShop, texts] = await Promise.all([
    tab === "about"
      ? Promise.resolve([])
      : getShopItemsOfShop(shopId, {
          offset: (page - 1) * PAGE_SIZE,
          limit: PAGE_SIZE,
          type,
        }),
    countShopItems(shopId, "OBJECT"),
    countShopItems(shopId, "SERVICE"),
    getShopTrust([shopId]),
    trustTexts(),
  ]);
  const trust = trustByShop.get(shopId) ?? { delivered: 0 };
  const total = tab === "services" ? services : objects;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const tabHref = (target: ShopTab, targetPage = 1) => {
    const search = new URLSearchParams();
    if (target !== "items") search.set("tab", target);
    if (targetPage > 1) search.set("page", String(targetPage));
    const query = search.toString();
    return `/shops/${shopId}${query ? `?${query}` : ""}`;
  };
  const tabs: { key: ShopTab; label: string; count?: number }[] = [
    { key: "items", label: t("tabs.items"), count: objects },
    { key: "services", label: t("tabs.services"), count: services },
    { key: "about", label: t("tabs.about") },
  ];
  const figures = [
    { value: String(objects + services), label: t("kpiListings") },
    ...texts.figures(trust),
  ];

  return (
    <div className="relative overflow-hidden">
      <GlowBackground />
      <div className={PAGE_SHELL}>
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/">{tShopping("home")}</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <ListLink href="/shopping">{tShopping("title")}</ListLink>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{shop.name}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <RememberListUrl />

        {shop.reportHidden && (
          <p className="rounded-xl border border-amber-300/40 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">
            {t("hiddenByModeration")}
          </p>
        )}

        <header>
          <div
            aria-hidden="true"
            className="h-28 rounded-2xl border border-nexus-accent/15 bg-[radial-gradient(80%_120%_at_20%_0%,rgba(158,208,255,0.25),transparent_60%),linear-gradient(120deg,#0e4569,#061e30)] sm:h-36"
          />
          <div className="-mt-8 flex flex-wrap items-end justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-end gap-4">
              <ShopLogo
                name={shop.name}
                logo={shop.logo}
                className="size-20 rounded-2xl border-4 border-nexus-bg text-2xl"
              />
              <div className="min-w-0 pb-1">
                <h1 className="truncate text-2xl font-bold tracking-tight text-nexus-fg sm:text-3xl">
                  {shop.name}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-2 pb-1">
              {isSeller ? (
                <Suspense fallback={null}>
                  <ShopButtons shopId={shop.id} />
                </Suspense>
              ) : (
                <>
                  <ReportMenu type="shop" id={shop.id} name={shop.name} />
                  <Button asChild size="sm">
                    <a href="#commander">{t("askQuote")}</a>
                  </Button>
                </>
              )}
            </div>
          </div>
        </header>

        <dl
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
          title={tShopping("trust.title")}
        >
          {figures.map((figure) => (
            <div key={figure.label} className={cn(GLASS_CARD, "px-4 py-3")}>
              <dd className="font-mono text-2xl font-semibold text-nexus-bright">
                {figure.value}
              </dd>
              <dt className={cn("text-xs", MUTED)}>{figure.label}</dt>
            </div>
          ))}
        </dl>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section className="min-w-0 space-y-4">
            <nav
              aria-label={t("tabsLabel")}
              className="flex gap-1 border-b border-nexus-accent/15"
            >
              {tabs.map((entry) => (
                <Link
                  key={entry.key}
                  href={tabHref(entry.key)}
                  scroll={false}
                  aria-current={tab === entry.key ? "page" : undefined}
                  className={cn(
                    "-mb-px border-b-2 px-3 py-2 text-sm transition-colors",
                    tab === entry.key
                      ? "border-nexus-bright font-semibold text-nexus-fg"
                      : "border-transparent text-nexus-accent/80 hover:text-nexus-fg",
                  )}
                >
                  {entry.label}
                  {entry.count !== undefined && (
                    <span className="ml-1.5 font-mono text-xs opacity-70">
                      {entry.count}
                    </span>
                  )}
                </Link>
              ))}
            </nav>

            {tab === "about" ? (
              <div className={cn(GLASS_CARD, "p-5")}>
                <MarkdownContent content={shop.description} />
              </div>
            ) : shopItems.length === 0 ? (
              <p className={cn(GLASS_CARD, "p-6", MUTED)}>
                {tab === "services" ? t("noServices") : t("noItems")}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {shopItems.map((item) => {
                  const available = Math.max(
                    0,
                    item.stock - (item.reserved ?? 0),
                  );
                  const tag = stockTag(item.type, available);
                  const family = listingFamily(item);
                  return (
                    <ListingCard
                      key={item.id}
                      href={`/shopping/i/${item.id}`}
                      name={item.name}
                      image={item.image}
                      family={family}
                      caption={[
                        tShopping(`families.${family}`),
                        item.type !== "SERVICE" &&
                          item.size !== undefined &&
                          `S${item.size}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      location={
                        item.location &&
                        [item.location.name, item.location.system]
                          .filter(Boolean)
                          .join(" · ")
                      }
                      price={`${format.number(Number(item.price))} aUEC`}
                      tag={{
                        tone: tag.tone,
                        label: tShopping(`stockTags.${tag.key}`, {
                          count: tag.count,
                        }),
                      }}
                    />
                  );
                })}
              </div>
            )}

            {tab !== "about" && totalPages > 1 && (
              <div className="flex items-center justify-center gap-2">
                {page > 1 && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={tabHref(tab, page - 1)}>{t("prev")}</Link>
                  </Button>
                )}
                <span className={cn("text-sm", MUTED)}>
                  {t("pageInfo", { page, totalPages })}
                </span>
                {page < totalPages && (
                  <Button asChild variant="outline" size="sm">
                    <Link href={tabHref(tab, page + 1)}>{t("next")}</Link>
                  </Button>
                )}
              </div>
            )}
          </section>

          <aside
            id="commander"
            className={cn(
              GLASS_CARD,
              "h-fit scroll-mt-24 space-y-3 p-4 lg:sticky lg:top-20",
            )}
          >
            <div className="flex items-center gap-2.5">
              <IconTile icon={MessageSquare} />
              <h2 className="font-semibold text-nexus-fg">
                {t("placeOrderCTA")}
              </h2>
            </div>
            {shop.reportHidden ? null : session?.user ? (
              <PlaceOrderForm shopId={shop.id} />
            ) : (
              <p className={cn("text-sm", MUTED)}>{t("loginToOrder")}</p>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
