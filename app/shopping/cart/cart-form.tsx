"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import {
  BuildingStorefrontIcon,
  MinusIcon,
  PlusIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CartGroup } from "@/lib/cart";
import { ListingVisual, MUTED, Tag } from "@/app/shopping/ui";
import { listingFamily } from "@/lib/listing-categories";
import { cn } from "@/lib/utils";
import {
  checkoutCartAction,
  removeFromCartAction,
  updateCartQuantityAction,
} from "./actions";

const BOX =
  "rounded-2xl border border-nexus-accent/15 bg-nexus-bg/50 p-5 space-y-4";
const RADIO =
  "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm transition-colors";
const STEP =
  "flex size-10 items-center justify-center hover:bg-nexus-accent/10 disabled:opacity-40";

/**
 * Le lieu de remise choisi pour un magasin : celui d'une de ses lignes (par
 * l'annonce), un autre lieu proposé, ou rien encore quand les lignes sont à
 * des lieux différents.
 */
type Pickup = { choice: string | "other" | null; proposed: string };

/** Les lieux distincts des lignes d'un magasin, avec une annonce de chacun. */
function lineLocations(group: CartGroup) {
  const seen = new Map<
    string,
    { listingId: string; name: string; system?: string; lineName: string }
  >();
  for (const line of group.lines) {
    if (!line.location || seen.has(line.location.id)) continue;
    seen.set(line.location.id, {
      listingId: line.listingId,
      name: line.location.name,
      system: line.location.system,
      lineName: line.name,
    });
  }
  return [...seen.values()];
}

/**
 * Le panier groupé par magasin : quantités, lieu de remise et message pour
 * chacun, puis la validation, qui crée une commande par magasin.
 */
export function CartForm({ groups }: { groups: CartGroup[] }) {
  const t = useTranslations("Cart");
  const format = useFormatter();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pickups, setPickups] = useState<Record<string, Pickup>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const pickupOf = (group: CartGroup): Pickup => {
    const places = lineLocations(group);
    const stored = pickups[group.shopId];
    // Un choix qui vise une ligne retirée du panier depuis ne compte plus.
    if (
      stored &&
      (stored.choice === "other" ||
        places.some((place) => place.listingId === stored.choice))
    ) {
      return stored;
    }
    return {
      choice:
        places.length === 0
          ? "other"
          : places.length === 1
            ? places[0].listingId
            : null,
      proposed: "",
    };
  };
  const setPickup = (shopId: string, pickup: Pickup) =>
    setPickups((current) => ({ ...current, [shopId]: pickup }));

  const total = groups.reduce((sum, group) => sum + group.subtotal, 0);
  const blocked = groups.some((group) =>
    group.lines.some((line) => line.problem),
  );
  const missingPickup = groups.find((group) => {
    const pickup = pickupOf(group);
    return (
      pickup.choice === null ||
      (pickup.choice === "other" && !pickup.proposed.trim())
    );
  });

  function run(task: () => Promise<unknown>) {
    setError(null);
    startTransition(async () => {
      await task();
      router.refresh();
    });
  }

  function checkout() {
    setError(null);
    startTransition(async () => {
      const result = await checkoutCartAction({
        shops: groups.map((group) => {
          const pickup = pickupOf(group);
          return {
            shopId: group.shopId,
            proposedPickup:
              pickup.choice === "other" ? pickup.proposed : undefined,
            pickupListingId:
              pickup.choice && pickup.choice !== "other"
                ? pickup.choice
                : undefined,
            note: notes[group.shopId],
            expectedSubtotal: group.subtotal,
          };
        }),
      });
      // Sans erreur, l'action redirige vers les commandes créées.
      if (result?.error) {
        const shop = groups.find((group) => group.shopId === result.shopId);
        setError(t(`errors.${result.error}`, { shop: shop?.shopName ?? "" }));
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="min-w-0 flex-[999_1_560px] space-y-5">
        {groups.map((group, index) => {
          const pickup = pickupOf(group);
          return (
            <section key={group.shopId} className={BOX}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-semibold">
                  <BuildingStorefrontIcon
                    aria-hidden="true"
                    className="size-5 text-nexus-accent"
                  />
                  <Link
                    href={`/shops/${group.shopId}`}
                    className="text-nexus-bright hover:underline"
                  >
                    {group.shopName}
                  </Link>
                </h2>
                <span className={cn("flex items-center gap-2 text-xs", MUTED)}>
                  {groups.length > 1 &&
                    t("orderOf", { n: index + 1, total: groups.length })}
                  {pickup.choice === null ||
                  (pickup.choice === "other" && !pickup.proposed.trim()) ? (
                    <Tag tone="warn">{t("pickupToChoose")}</Tag>
                  ) : group.lines.some((line) => line.problem) ? (
                    <Tag tone="bad">{t("lineToFix")}</Tag>
                  ) : (
                    <Tag tone="ok">{t("readyToValidate")}</Tag>
                  )}
                </span>
              </div>

              <ul className="divide-y divide-nexus-accent/10 border-t border-nexus-accent/10">
                {group.lines.map((line) => (
                  <li
                    key={line.listingId}
                    className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3"
                  >
                    <ListingVisual
                      image={line.image}
                      family={listingFamily({ category: line.category })}
                      width={56}
                      height={56}
                      className="size-14 shrink-0 rounded-lg"
                    />
                    <div className="min-w-0 flex-[1_1_200px]">
                      <Link
                        href={`/shopping/i/${line.listingId}`}
                        className="font-semibold text-nexus-bright hover:underline"
                      >
                        {line.name}
                      </Link>
                      <p className={cn("text-xs", MUTED)}>
                        {t("unitLine", {
                          price: format.number(line.unitPrice),
                          available: line.available,
                        })}
                      </p>
                      {line.problem && (
                        <p className="mt-1 text-sm text-amber-200">
                          {t(`problems.${line.problem}`, {
                            available: line.available,
                          })}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center overflow-hidden rounded-md border border-nexus-accent/30">
                      <button
                        type="button"
                        className={STEP}
                        aria-label={t("quantityLess")}
                        disabled={isPending || line.quantity <= 1}
                        onClick={() =>
                          run(() =>
                            updateCartQuantityAction(
                              line.listingId,
                              Math.min(
                                line.quantity - 1,
                                Math.max(1, line.available),
                              ),
                            ),
                          )
                        }
                      >
                        <MinusIcon aria-hidden="true" className="size-4" />
                      </button>
                      <span className="w-10 border-x border-nexus-accent/30 text-center font-mono leading-10">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        className={STEP}
                        aria-label={t("quantityMore")}
                        disabled={isPending || line.quantity >= line.available}
                        onClick={() =>
                          run(() =>
                            updateCartQuantityAction(
                              line.listingId,
                              line.quantity + 1,
                            ),
                          )
                        }
                      >
                        <PlusIcon aria-hidden="true" className="size-4" />
                      </button>
                    </div>
                    <span className="w-28 text-right font-mono font-bold">
                      {format.number(line.unitPrice * line.quantity)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("remove", { name: line.name })}
                      disabled={isPending}
                      onClick={() =>
                        run(() => removeFromCartAction(line.listingId))
                      }
                    >
                      <TrashIcon aria-hidden="true" className="size-5" />
                    </Button>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap gap-4 border-t border-nexus-accent/10 pt-4">
                <fieldset
                  id={`pickup-${group.shopId}`}
                  className="min-w-0 flex-[1_1_300px] scroll-mt-24 space-y-2"
                >
                  <legend className="mb-2 text-sm font-semibold">
                    {t("pickup")}
                  </legend>
                  {lineLocations(group).map((place) => (
                    <label
                      key={place.listingId}
                      className={cn(
                        RADIO,
                        pickup.choice === place.listingId
                          ? "border-nexus-bright bg-nexus-bright/6"
                          : "border-nexus-accent/20",
                      )}
                    >
                      <input
                        type="radio"
                        name={`pickup-${group.shopId}`}
                        className="mt-1"
                        checked={pickup.choice === place.listingId}
                        onChange={() =>
                          setPickup(group.shopId, {
                            ...pickup,
                            choice: place.listingId,
                          })
                        }
                      />
                      <span>
                        <span className="block">
                          {place.name}
                          {place.system && (
                            <span className={MUTED}> · {place.system}</span>
                          )}
                        </span>
                        <span className={cn("text-xs", MUTED)}>
                          {group.location
                            ? t("pickupListing")
                            : t("pickupOfLine", { name: place.lineName })}
                        </span>
                      </span>
                    </label>
                  ))}
                  {lineLocations(group).length === 0 && (
                    <p className={cn("text-xs", MUTED)}>{t("pickupNone")}</p>
                  )}
                  <label
                    className={cn(
                      RADIO,
                      pickup.choice === "other"
                        ? "border-nexus-bright bg-nexus-bright/6"
                        : "border-nexus-accent/20",
                    )}
                  >
                    <input
                      type="radio"
                      name={`pickup-${group.shopId}`}
                      className="mt-1"
                      checked={pickup.choice === "other"}
                      onChange={() =>
                        setPickup(group.shopId, { ...pickup, choice: "other" })
                      }
                    />
                    <span>{t("pickupOther")}</span>
                  </label>
                  {pickup.choice === "other" && (
                    <Input
                      value={pickup.proposed}
                      onChange={(event) =>
                        setPickup(group.shopId, {
                          ...pickup,
                          proposed: event.target.value,
                        })
                      }
                      placeholder={t("pickupOtherPlaceholder")}
                      aria-label={t("pickupOther")}
                      maxLength={200}
                    />
                  )}
                </fieldset>
                <div className="min-w-0 flex-[1_1_220px] space-y-2">
                  <label
                    htmlFor={`note-${group.shopId}`}
                    className="block text-sm font-semibold"
                  >
                    {t("note")}
                  </label>
                  <Input
                    id={`note-${group.shopId}`}
                    value={notes[group.shopId] ?? ""}
                    onChange={(event) =>
                      setNotes((current) => ({
                        ...current,
                        [group.shopId]: event.target.value,
                      }))
                    }
                    placeholder={t("notePlaceholder")}
                    maxLength={2000}
                  />
                </div>
              </div>

              <div className="flex items-baseline justify-between text-sm">
                <span className={MUTED}>{t("subtotal")}</span>
                <span className="font-mono text-base font-bold">
                  {format.number(group.subtotal)} aUEC
                </span>
              </div>
            </section>
          );
        })}
      </div>

      <aside className={cn(BOX, "min-w-0 flex-[1_1_300px] lg:sticky lg:top-4")}>
        <h2 className="font-semibold">{t("recap")}</h2>
        <ul className="space-y-2 text-sm">
          {groups.map((group) => (
            <li key={group.shopId} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{group.shopName}</span>
              <span className="font-mono">{format.number(group.subtotal)}</span>
            </li>
          ))}
        </ul>
        <div className="flex items-baseline justify-between border-t border-nexus-accent/15 pt-3">
          <span className="font-semibold">{t("total")}</span>
          <span className="font-mono text-xl font-bold text-nexus-tint-92">
            {format.number(total)} aUEC
          </span>
        </div>
        <p className="rounded-lg bg-nexus-accent/8 px-3 py-2 text-sm">
          {t("explain", { count: groups.length })}
        </p>
        {blocked && <p className="text-sm text-amber-200">{t("blocked")}</p>}
        {error && <p className="text-sm text-red-300">{error}</p>}
        {missingPickup && !blocked ? (
          // Le bouton dit ce qui manque et y mène, au lieu d'être grisé.
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-12 w-full py-2 whitespace-normal"
            onClick={() => {
              const target = document.getElementById(
                `pickup-${missingPickup.shopId}`,
              );
              target?.scrollIntoView({ behavior: "smooth", block: "center" });
              target?.querySelector("input")?.focus({ preventScroll: true });
            }}
          >
            {t("choosePickupOf", { shop: missingPickup.shopName })}
          </Button>
        ) : (
          <Button
            type="button"
            className="h-12 w-full"
            disabled={isPending || blocked}
            onClick={checkout}
          >
            {isPending
              ? t("validating")
              : t("validate", { count: groups.length })}
          </Button>
        )}
        <p className={cn("text-xs", MUTED)}>{t("paymentNote")}</p>
      </aside>
    </div>
  );
}
