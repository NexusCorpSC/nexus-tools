"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { replaceQuery, useScrollRestore, useUrlFilters } from "@/lib/list-url";
import { useLocale, useTranslations } from "next-intl";
import { InventoryItemWithLocation } from "@/types/inventory";
import {
  ArrowDownTrayIcon,
  CubeIcon,
  InboxStackIcon,
  LockClosedIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  PlusIcon,
  TableCellsIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import type { ParcelView } from "@/lib/parcels";
import { PARCEL_PARAM, ReceiveParcelDialog, SentParcelDialog } from "./parcels";
import { cn, roundQty } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type PackageItem, availableOf, groupByLocation } from "./grouping";
import { useDebounce } from "./location-combobox";
import { InventoryGroupCard } from "./group-card";
import { AddItemDialog } from "./item-dialogs";
import { PackageSidebar } from "./package-sidebar";

export { LocationCombobox } from "./location-combobox";
export {
  type ItemGroup,
  type LocationSection,
  groupByLocation,
} from "./grouping";
export { QualityBadge } from "./quality-badge";

// ─── InventoryGrid ────────────────────────────────────────────────────────────

export function InventoryGrid() {
  const t = useTranslations("Inventory");
  const locale = useLocale();

  const [items, setItems] = useState<InventoryItemWithLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const searchParams = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(searchParams.get("q") ?? "");
  const [locationFilter, setLocationFilter] = useState(
    searchParams.get("location") ?? "all",
  );
  const [qualityFilter, setQualityFilter] = useState(
    searchParams.get("quality") ?? "",
  );
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [packageItems, setPackageItems] = useState<PackageItem[]>([]);
  const [sentParcel, setSentParcel] = useState<ParcelView | null>(null);
  // A parcel link (`/inventory?parcel=K7QM2X9A`) opens the receiving dialog
  // with its code in; the address is cleaned, so a reload does not reopen it.
  const linkedCode = searchParams.get(PARCEL_PARAM) ?? undefined;
  const [receiveOpen, setReceiveOpen] = useState(linkedCode !== undefined);
  const [receiveCode, setReceiveCode] = useState(linkedCode);
  useEffect(() => {
    if (linkedCode === undefined) return;
    setReceiveCode(linkedCode);
    setReceiveOpen(true);
    replaceQuery({ [PARCEL_PARAM]: null });
  }, [linkedCode]);

  const handleAddToPackage = useCallback(
    (item: InventoryItemWithLocation, quantity: number) => {
      setPackageItems((prev) => {
        const existing = prev.find((pi) => pi.item.id === item.id);
        if (existing) {
          // Accumulate, capped to available stock
          const newQty = Math.min(
            existing.quantity + quantity,
            availableOf(item),
          );
          return prev.map((pi) =>
            pi.item.id === item.id ? { ...pi, quantity: newQty } : pi,
          );
        }
        return [...prev, { item, quantity }];
      });
    },
    [],
  );

  const heldNames = useMemo(
    () =>
      [...new Set(items.map((item) => item.name))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [items],
  );

  const debouncedQuery = useDebounce(searchQuery, 300);
  const debouncedQuality = useDebounce(qualityFilter, 300);
  // Filters live in the address: back from another page finds them.
  useUrlFilters({
    q: debouncedQuery,
    quality: debouncedQuality.trim(),
    location: locationFilter === "all" ? null : locationFilter,
  });
  useScrollRestore(!loading);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set("query", debouncedQuery);
      if (debouncedQuality.trim())
        params.set("quality", debouncedQuality.trim());

      const res = await fetch(`/api/inventory/items?${params.toString()}`);
      if (!res.ok) return;
      const data: InventoryItemWithLocation[] = await res.json();
      setItems(data);
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, debouncedQuality]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const sections = useMemo(() => groupByLocation(items), [items]);
  const shown =
    locationFilter === "all"
      ? sections
      : sections.filter((section) => section.key === locationFilter);

  const packaged = useMemo(
    () => new Map(packageItems.map((pi) => [pi.item.id, pi.quantity])),
    [packageItems],
  );

  const number = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }),
    [locale],
  );

  const chips = [
    {
      key: "all",
      label: t("filterAll"),
      count: sections.reduce((sum, section) => sum + section.count, 0),
    },
    ...sections.map((section) => ({
      key: section.key,
      label: section.location?.name ?? t("locationUnknown"),
      count: section.count,
    })),
  ];

  return (
    <div className="flex gap-6 items-start">
      <div className="flex-1 min-w-0 space-y-4">
        {/* Toolbar */}
        <div className="flex flex-wrap gap-2.5 items-center">
          <label className="relative flex-1 min-w-48">
            <span className="sr-only">{t("searchPlaceholder")}</span>
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-nexus-dim pointer-events-none" />
            <Input
              className="h-10 pl-9 bg-nexus-shade-26 border-nexus-accent/20"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("searchPlaceholder")}
            />
          </label>

          <label className="flex h-10 items-center gap-2 rounded-md border border-nexus-accent/20 bg-nexus-shade-26 pl-3 pr-1.5 text-sm">
            <span className="text-nexus-dim whitespace-nowrap">
              {t("filterQualityLabel")}
            </span>
            <Input
              type="number"
              min={0}
              step={1}
              value={qualityFilter}
              onChange={(e) => setQualityFilter(e.target.value)}
              placeholder="0"
              className="h-7 w-16 px-2 font-mono text-sm"
            />
            {qualityFilter && (
              <button
                type="button"
                onClick={() => setQualityFilter("")}
                aria-label={t("filterQualityClear")}
                className="text-nexus-dim hover:text-nexus-bright"
              >
                <XMarkIcon className="size-4" />
              </button>
            )}
          </label>

          <Button
            onClick={() => setShowAddDialog(true)}
            variant="outline"
            className="h-10 border-nexus-accent/35 bg-transparent"
          >
            <PlusIcon className="size-4" />
            {t("addItemButton")}
          </Button>
          <Button asChild className="h-10">
            <Link href="/inventory/quick-add">
              <TableCellsIcon className="size-4" />
              {t("quickAddButton")}
            </Link>
          </Button>
          <Button
            variant="outline"
            className="h-10 border-nexus-accent/35 bg-transparent"
            onClick={() => {
              setReceiveCode(undefined);
              setReceiveOpen(true);
            }}
          >
            <ArrowDownTrayIcon className="size-4" />
            {t("receiveParcel")}
          </Button>
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="h-10 w-10"
            title={t("parcelsLink")}
          >
            <Link href="/inventory/parcels" aria-label={t("parcelsLink")}>
              <InboxStackIcon className="size-5" />
            </Link>
          </Button>
        </div>

        {/* Places */}
        {!loading && items.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {chips.map((chip) => {
              const on = locationFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setLocationFilter(chip.key)}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-[13px] transition-colors",
                    on
                      ? "border-nexus-accent bg-nexus-accent font-semibold text-nexus-deep"
                      : "border-nexus-accent/25 text-nexus-fg hover:border-nexus-accent/55",
                  )}
                >
                  {chip.label}
                  <span className="font-mono text-xs opacity-70">
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-36 rounded-xl animate-pulse bg-nexus-shade-26"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16">
            <CubeIcon className="size-10 mx-auto mb-3 text-nexus-dim" />
            <p className="font-medium">{t("emptyTitle")}</p>
            <p className="text-sm mt-1 text-nexus-dim">{t("emptySubtitle")}</p>
          </div>
        ) : (
          <div className="space-y-7">
            {shown.map((section) => (
              <section key={section.key} className="space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  {section.location?.privatePlaceSlug ? (
                    <LockClosedIcon className="size-4 shrink-0 text-[#c4b2ff]" />
                  ) : (
                    <MapPinIcon className="size-4 shrink-0 text-nexus-dim" />
                  )}
                  <h2 className="text-[15px] font-semibold text-nexus-bright">
                    {section.location?.privatePlaceSlug ? (
                      <Link
                        href={`/lieux/${section.location.privatePlaceSlug}`}
                        className="hover:text-[#c4b2ff] hover:underline"
                      >
                        {section.location.name}
                      </Link>
                    ) : (
                      (section.location?.name ?? t("locationUnknown"))
                    )}
                  </h2>
                  <span className="font-mono text-xs text-nexus-dim">
                    {t("sectionCount", { count: section.count })}
                    {section.scu > 0 &&
                      ` · ${number.format(roundQty(section.scu))} SCU`}
                  </span>
                  <span className="h-px flex-1 bg-nexus-accent/12" />
                  {/* Un lieu qu'il a nommé lui-même devient un lieu privé, lots compris. */}
                  {section.location?.userId &&
                    !section.location.placeSlug &&
                    !section.location.privatePlaceSlug && (
                      <Link
                        href={`/lieux/proposer?prive=1&emplacement=${section.location.id}&nom=${encodeURIComponent(section.location.name)}`}
                        className="inline-flex items-center gap-1 text-xs text-[#c4b2ff]/80 hover:text-[#c4b2ff] hover:underline"
                      >
                        <LockClosedIcon className="size-3.5" />
                        {t("completePrivatePlace")}
                      </Link>
                    )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 items-start">
                  {section.groups.map((group) => (
                    <InventoryGroupCard
                      key={group.key + group.lots.map((l) => l.id).join()}
                      group={group}
                      packaged={packaged}
                      onRefresh={fetchItems}
                      onAddToPackage={handleAddToPackage}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <AddItemDialog
          open={showAddDialog}
          onClose={() => setShowAddDialog(false)}
          onCreated={fetchItems}
          heldNames={heldNames}
        />
      </div>
      {/* end main column */}

      {packageItems.length > 0 && (
        <PackageSidebar
          items={packageItems}
          onUpdate={setPackageItems}
          onRefresh={fetchItems}
          onSent={setSentParcel}
        />
      )}

      <SentParcelDialog
        parcel={sentParcel}
        onClose={() => setSentParcel(null)}
        onCancelled={fetchItems}
      />
      <ReceiveParcelDialog
        open={receiveOpen}
        initialCode={receiveCode}
        onOpenChange={setReceiveOpen}
        onReceived={fetchItems}
      />
    </div>
  );
}
