import {
  getShopItem,
  isListingOnSale,
  isUserSellerOfShop,
} from "@/lib/shop-items";
import { syncLinkedListings } from "@/lib/shop-stock";
import { ReportMenu } from "@/components/report-menu";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { ObjectId } from "bson";
import { BuyBox, LoginToBuy } from "./buy-box";
import Link from "next/link";
import type { Metadata } from "next";
import { ChatBubbleLeftIcon, MapPinIcon } from "@heroicons/react/24/outline";
import type { ReactNode } from "react";
import { getShopTrust } from "@/lib/shop-trust";
import { trustTexts } from "@/app/shopping/trust";
import { getFormatter, getTranslations } from "next-intl/server";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { ListLink } from "@/components/list-link";
import {
  ListingVisual,
  MUTED,
  PAGE_SHELL,
  ShopLogo,
  stockTag,
  Tag,
} from "@/app/shopping/ui";
import { listingFamily } from "@/lib/listing-categories";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ itemId: string }>;
}): Promise<Metadata> {
  const item = await getShopItem((await params).itemId);

  if (!item || !isListingOnSale(item, item.shop)) {
    return { title: "Article introuvable", robots: { index: false } };
  }

  const description = item.description
    ? item.description.slice(0, 160)
    : `${item.name} — ${item.price} aUEC. Vendu par ${item.shop.name} sur Nexus Tools.`;

  return {
    title: item.name,
    description,
    alternates: { canonical: `/shopping/i/${item.id}` },
    openGraph: {
      title: `${item.name} — Marketplace Nexus Tools`,
      description,
      url: `https://tools.services.nexus/shopping/i/${item.id ?? ""}`,
      images: item.image ? [{ url: item.image, alt: item.name }] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: `${item.name} — Marketplace Nexus Tools`,
      description,
      images: item.image ? [item.image] : undefined,
    },
  };
}

export default async function ShopItemDetailsPage({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  const t = await getTranslations("ShoppingItem");
  const tShopping = await getTranslations("Shopping");
  const format = await getFormatter();

  const { itemId } = await params;
  await syncLinkedListings({ id: itemId });
  const [item, session] = await Promise.all([
    getShopItem(itemId),
    auth.api.getSession({ headers: await headers() }),
  ]);
  const isSeller =
    !!item &&
    !!session?.user?.id &&
    (await isUserSellerOfShop(item.shop.id, new ObjectId(session.user.id)));
  const onSale = !!item && isListingOnSale(item, item.shop);

  // Une annonce retirée ou masquée n'existe plus que pour ses vendeurs.
  if (!item || (!onSale && !isSeller)) {
    return (
      <div className={PAGE_SHELL}>
        <h1 className="text-2xl font-bold">{t("notFound")}</h1>
        <ListLink href="/shopping" className="text-[#CCE7FF] hover:underline">
          {t("backToShopping")}
        </ListLink>
      </div>
    );
  }

  const available = Math.max(0, item.stock - (item.reserved ?? 0));
  const canBuy = onSale && item.type === "OBJECT" && available > 0;
  const tag = stockTag(item.type, available);
  const [trustByShop, texts] = await Promise.all([
    getShopTrust([item.shop.id]),
    trustTexts(),
  ]);
  const trust = trustByShop.get(item.shop.id) ?? { delivered: 0 };
  const specs: [string, ReactNode, boolean?][] = [];
  if (item.size !== undefined) specs.push([t("size"), `S${item.size}`, true]);
  if (item.category) specs.push([t("category"), item.category]);
  if (item.manufacturer) specs.push([t("manufacturer"), item.manufacturer]);
  if (item.location?.system) {
    specs.push([t("system"), item.location.system]);
  }

  return (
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
            <BreadcrumbLink href={`/shops/${item.shop.id}`}>
              {item.shop.name}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{item.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {!onSale && (
        <p className="rounded-xl border border-amber-300/40 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">
          {item.reportHidden || item.shop.reportHidden
            ? t("hiddenByModeration")
            : t("hiddenBySeller")}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[1.05fr_1fr]">
        <div className="space-y-4">
          <ListingVisual
            image={item.image}
            alt={item.name}
            family={listingFamily(item)}
            caption={tShopping(`families.${listingFamily(item)}`)}
            className="aspect-16/10 w-full rounded-2xl border border-[#9ED0FF]/15"
            iconClassName="size-[30%]"
            width={700}
            height={525}
          />
          {specs.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-[#C9E4FF]">{t("specs")}</h2>
                {item.itemSlug && (
                  <Link
                    href={`/items/${item.itemSlug}`}
                    className="text-sm text-[#CCE7FF] hover:underline"
                  >
                    {t("catalogueLink")}
                  </Link>
                )}
              </div>
              <dl className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2">
                {specs.map(([label, value, mono]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-[#9ED0FF]/15 bg-[#0B3A5A]/60 px-3 py-2.5"
                  >
                    <dt className={cn("text-xs", MUTED)}>{label}</dt>
                    <dd
                      className={cn(
                        "mt-0.5 font-semibold break-words text-[#C9E4FF]",
                        mono && "font-mono text-lg",
                      )}
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </div>

        <section aria-labelledby="information-heading" className="space-y-5">
          <h2 id="information-heading" className="sr-only">
            {t("productInfo")}
          </h2>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Tag tone={tag.tone}>
                {t(`stockTags.${tag.key}`, { count: tag.count })}
              </Tag>
              <Tag tone="dim">{t(`types.${item.type}`)}</Tag>
            </div>
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-3xl font-bold tracking-tight text-[#CCE7FF] sm:text-4xl">
                {item.name}
              </h1>
              {!isSeller && (
                <ReportMenu type="listing" id={item.id} name={item.name} />
              )}
            </div>
          </div>

          {item.description && (
            <p className="prose prose-invert text-base whitespace-pre-wrap">
              {item.description}
            </p>
          )}

          <div className="space-y-4 rounded-xl border border-[#9ED0FF]/30 bg-[#062338]/45 p-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-2xl font-bold text-[#CFE8FF]">
                {format.number(Number(item.price))} aUEC
              </span>
              <span className={cn("text-sm", MUTED)}>{t("perUnit")}</span>
            </div>
            {item.location && (
              <p className="flex items-start gap-2 text-sm">
                <MapPinIcon
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-[#9ED0FF]"
                />
                <span>
                  <span className="text-[#C9E4FF]">{item.location.name}</span>
                  {item.location.system && (
                    <span className={MUTED}> · {item.location.system}</span>
                  )}
                  <span className={cn("block text-xs", MUTED)}>
                    {t("pickupHere")}
                  </span>
                </span>
              </p>
            )}
            {canBuy && !isSeller && session?.user && (
              <BuyBox
                listingId={item.id}
                name={item.name}
                unitPrice={Number(item.price) || 0}
                available={available}
                pickupName={item.location?.name}
              />
            )}
            {canBuy && !session?.user && (
              <LoginToBuy
                href={`/login?callbackUrl=${encodeURIComponent(`/shopping/i/${item.id}`)}`}
              />
            )}
            {isSeller ? (
              <div className="space-y-3">
                <p className={cn("text-sm", MUTED)}>
                  {t("ownListing")}{" "}
                  {t("stockSummary", {
                    stock: item.stock,
                    reserved: item.reserved ?? 0,
                  })}
                </p>
                <Button asChild variant="outline" className="w-full">
                  <Link href={`/shops/${item.shop.id}/bo/listings/${item.id}`}>
                    {t("manageListing")}
                  </Link>
                </Button>
              </div>
            ) : (
              <>
                {canBuy ? (
                  <p className={cn("flex items-center gap-1.5 text-xs", MUTED)}>
                    <ChatBubbleLeftIcon
                      aria-hidden="true"
                      className="size-4 shrink-0"
                    />
                    <span>
                      {t("askShopShort")}{" "}
                      <Link
                        href={`/shops/${item.shop.id}#commander`}
                        className="font-semibold text-[#CCE7FF] hover:underline"
                      >
                        {t("askShop")}
                      </Link>
                    </span>
                  </p>
                ) : (
                  <>
                    <Button asChild className="w-full">
                      <Link href={`/shops/${item.shop.id}#commander`}>
                        <ChatBubbleLeftIcon
                          aria-hidden="true"
                          className="size-4"
                        />
                        {t("askShop")}
                      </Link>
                    </Button>
                    <p className={cn("text-xs", MUTED)}>{t("askShopHelp")}</p>
                  </>
                )}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#9ED0FF]/15 bg-[#0B3A5A]/60 p-4">
            <ShopLogo
              name={item.shop.name}
              logo={item.shop.logo}
              className="size-11 rounded-xl"
            />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className={cn("text-xs", MUTED)}>{t("soldBy")}</p>
              <p className="truncate font-semibold text-[#C9E4FF]">
                {item.shop.name}
              </p>
              <dl
                className="flex flex-wrap gap-x-5 gap-y-1"
                title={tShopping("trust.title")}
              >
                {texts.figures(trust).map((figure) => (
                  <div
                    key={figure.label}
                    className="flex items-baseline gap-1.5"
                  >
                    <dd className="font-mono text-sm font-semibold text-[#CCE7FF]">
                      {figure.value}
                    </dd>
                    <dt className={cn("text-xs", MUTED)}>{figure.label}</dt>
                  </div>
                ))}
              </dl>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href={`/shops/${item.shop.id}`}>{t("seeShop")}</Link>
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
