"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { PhotoIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { listingFamily } from "@/lib/listing-categories";
import { GLASS_CARD, ListingCard, MUTED, stockTag } from "@/app/shopping/ui";
import type { ItemSummary } from "@/types/items";
import type { Location } from "@/types/inventory";
import { CatalogueFields, PickupField } from "./listing-fields";

const CHOICE =
  "flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition-colors";
const CHOICE_ON = "border-nexus-bright/70 bg-nexus-bright/6";
const CHOICE_OFF = "border-nexus-accent/20 hover:border-nexus-accent/45";
const LABEL = "block text-sm/6 font-medium";

/** Une étape numérotée du formulaire. */
function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn(GLASS_CARD, "space-y-4 p-5")}>
      <h2 className="flex items-center gap-2.5 font-semibold text-nexus-fg">
        <span className="grid size-7 place-items-center rounded-full border border-nexus-accent/30 font-mono text-xs text-nexus-accent">
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * La mise en vente en trois étapes (ce que je vends, d'où vient le stock,
 * prix et remise), avec l'aperçu de la carte telle qu'elle paraîtra.
 */
export function SellForm({
  shops,
  selectedShopId,
  action,
}: {
  shops: { id: string; name: string; logo?: string }[];
  selectedShopId?: string;
  action: (formData: FormData) => Promise<void>;
}) {
  const t = useTranslations("ShoppingNewItem");
  const tShopping = useTranslations("Shopping");
  const format = useFormatter();
  const [shopId, setShopId] = useState(selectedShopId ?? shops[0]?.id ?? "");
  const [type, setType] = useState<"OBJECT" | "SERVICE">("OBJECT");
  const [catalogue, setCatalogue] = useState<{
    name: string;
    item: ItemSummary | null;
  }>({ name: "", item: null });
  const [source, setSource] = useState<"manual" | "lot">("manual");
  const [stock, setStock] = useState("1");
  const [price, setPrice] = useState("5000");
  const [location, setLocation] = useState<Location | null>(null);

  const shop = shops.find((entry) => entry.id === shopId);
  const family = listingFamily({
    type,
    category: catalogue.item?.category,
  });
  const priceValue = Number(price);
  const tag = stockTag(type, Number(stock) || 0);
  const lotOnly = type === "OBJECT" && source === "lot";

  return (
    <form
      action={action}
      className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]"
    >
      <div className="min-w-0 space-y-5">
        <Step n={1} title={t("steps.what")}>
          <div className="space-y-2">
            <label htmlFor="shopId" className={LABEL}>
              {t("itemShop")}
            </label>
            <select
              id="shopId"
              name="shopId"
              value={shopId}
              onChange={(event) => setShopId(event.target.value)}
              required
              className="h-9 w-full rounded-md border border-nexus-accent/30 bg-nexus-bg/60 px-2 text-sm text-nexus-fg"
            >
              {shops.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="space-y-2">
            <legend className={cn(LABEL, "mb-2")}>{t("itemType")}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(["OBJECT", "SERVICE"] as const).map((value) => (
                <label
                  key={value}
                  className={cn(
                    CHOICE,
                    type === value ? CHOICE_ON : CHOICE_OFF,
                  )}
                >
                  <input
                    type="radio"
                    name="type"
                    value={value}
                    checked={type === value}
                    onChange={() => setType(value)}
                    className="mt-1"
                  />
                  <span>
                    <span className="block font-semibold text-nexus-fg">
                      {t(`itemTypes.${value}`)}
                    </span>
                    <span className={cn("text-xs", MUTED)}>
                      {t(`typeHelp.${value}`)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <CatalogueFields onChange={setCatalogue} />

          <div className="space-y-2">
            <label htmlFor="description" className={LABEL}>
              {t("itemDescription")}
            </label>
            <Textarea
              id="description"
              name="description"
              rows={3}
              required
              maxLength={5000}
            />
            <p className={cn("text-sm", MUTED)}>{t("itemDescriptionHelper")}</p>
          </div>
        </Step>

        <Step n={2} title={t("steps.stock")}>
          {type === "SERVICE" ? (
            <>
              {/* Un service se vend sur devis : il reste visible sans stock. */}
              <input type="hidden" name="stock" value="1" />
              <p className={cn("text-sm", MUTED)}>{t("serviceNoStock")}</p>
            </>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["manual", "lot"] as const).map((value) => (
                  <label
                    key={value}
                    className={cn(
                      CHOICE,
                      source === value ? CHOICE_ON : CHOICE_OFF,
                    )}
                  >
                    <input
                      type="radio"
                      name="stockSource"
                      checked={source === value}
                      onChange={() => setSource(value)}
                      className="mt-1"
                    />
                    <span>
                      <span className="block font-semibold text-nexus-fg">
                        {t(`stockSource.${value}`)}
                      </span>
                      <span className={cn("text-xs", MUTED)}>
                        {t(`stockSourceHelp.${value}`)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {source === "manual" ? (
                <div className="space-y-2">
                  <label htmlFor="stock" className={LABEL}>
                    {t("itemStock")}
                  </label>
                  <Input
                    id="stock"
                    name="stock"
                    type="number"
                    step={1}
                    min={0}
                    max={1000000}
                    required
                    value={stock}
                    onChange={(event) => setStock(event.target.value)}
                    className="w-40"
                  />
                  <p className={cn("text-sm", MUTED)}>{t("itemStockHelp")}</p>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl bg-nexus-accent/8 p-4 text-sm">
                  <p>{t("stockLotExplain")}</p>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/inventory">{t("stockLotLink")}</Link>
                  </Button>
                </div>
              )}
            </>
          )}
        </Step>

        <Step n={3} title={t("steps.price")}>
          <div className="space-y-2">
            <label htmlFor="price" className={LABEL}>
              {t("itemPrice")}
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="price"
                name="price"
                type="number"
                step={1}
                min={0}
                required
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                className="w-48 font-mono"
              />
              <span className={cn("text-sm", MUTED)}>aUEC</span>
            </div>
          </div>
          <PickupField onChange={setLocation} />
          <div className="space-y-2">
            <span className={LABEL}>{t("itemImage")}</span>
            <label
              htmlFor="image"
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-nexus-accent/30 px-4 py-4 text-sm hover:border-nexus-accent/60"
            >
              <PhotoIcon aria-hidden="true" className="size-8 shrink-0" />
              <span>
                <span className="block font-semibold text-nexus-fg">
                  {t("itemImageUpload")}
                </span>
                <span className={cn("text-xs", MUTED)}>
                  {t("itemImageFormats")} · {t("itemImageOptional")}
                </span>
              </span>
              <input
                id="image"
                name="image"
                type="file"
                className="sr-only"
                accept=".png,.jpg,.jpeg"
              />
            </label>
          </div>
        </Step>

        <div className="flex items-center justify-end gap-x-6">
          <Link href="/shopping" className="text-sm/6 font-semibold">
            {t("cancel")}
          </Link>
          <Button type="submit" disabled={lotOnly}>
            {t("addArticle")}
          </Button>
        </div>
      </div>

      <aside className="space-y-2 lg:sticky lg:top-20">
        <p
          className={cn(
            "text-xs font-semibold tracking-wider uppercase",
            MUTED,
          )}
        >
          {t("preview")}
        </p>
        <ListingCard
          href="#"
          name={catalogue.name.trim() || t("previewName")}
          image={catalogue.item?.imageUrl}
          family={family}
          caption={tShopping(`families.${family}`)}
          details={
            type === "OBJECT"
              ? [catalogue.item?.category, catalogue.item?.manufacturer]
                  .filter(Boolean)
                  .join(" · ") || undefined
              : undefined
          }
          location={
            location
              ? [location.name, location.system].filter(Boolean).join(" · ")
              : undefined
          }
          price={`${Number.isFinite(priceValue) ? format.number(priceValue) : "—"} aUEC`}
          tag={{
            tone: tag.tone,
            label: tShopping(`stockTags.${tag.key}`, { count: tag.count }),
          }}
          shop={shop && { href: "#", name: shop.name, logo: shop.logo }}
        />
      </aside>
    </form>
  );
}
