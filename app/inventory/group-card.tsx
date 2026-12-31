"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { InventoryItemWithLocation } from "@/types/inventory";
import {
  ArchiveBoxIcon,
  PaperAirplaneIcon,
  PencilIcon,
} from "@heroicons/react/24/outline";
import { cn, roundQty } from "@/lib/utils";
import { LotSaleBadge, SellLotButton } from "./sell-lot";
import { toDisplayQty } from "@/lib/units";
import { Button } from "@/components/ui/button";
import type { ItemGroup } from "./grouping";
import { QualityBadge } from "./quality-badge";
import {
  AddToPackagePopover,
  AdjustQuantityPopover,
  DeleteConfirmPopover,
  ICON_BUTTON,
  MoveItemPopover,
} from "./item-popovers";
import { EditItemDialog } from "./item-dialogs";

// ─── InventoryGroupCard ───────────────────────────────────────────────────────

export function InventoryGroupCard({
  group,
  packaged,
  onRefresh,
  onAddToPackage,
}: {
  group: ItemGroup;
  packaged: Map<string, number>;
  onRefresh: () => void;
  onAddToPackage: (item: InventoryItemWithLocation, quantity: number) => void;
}) {
  const t = useTranslations("Inventory");
  const locale = useLocale();
  const [editing, setEditing] = useState<InventoryItemWithLocation | null>(
    null,
  );
  const [activeId, setActiveId] = useState(group.lots[0].id);
  const [orgVisible, setOrgVisible] = useState<Record<string, boolean>>({});
  const [orgPending, setOrgPending] = useState(false);

  const number = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }),
    [locale],
  );
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }),
    [locale],
  );

  const multi = group.lots.length > 1;
  // The lot the footer acts on: the one picked, or the first if it is gone.
  const active = group.lots.find((lot) => lot.id === activeId) ?? group.lots[0];
  const total = roundQty(
    group.lots.reduce(
      (sum, lot) => sum + toDisplayQty(lot.quantity, lot.unit),
      0,
    ),
  );
  const latest = group.lots.reduce((a, b) =>
    a.updatedAt > b.updatedAt ? a : b,
  );

  const visible = (lot: InventoryItemWithLocation) =>
    orgVisible[lot.id] ?? lot.orgVisible;
  const allVisible = group.lots.every(visible);
  const someVisible = group.lots.some(visible);

  const handleToggleOrgVisible = async () => {
    const next = !allVisible;
    const before = orgVisible;
    setOrgVisible(Object.fromEntries(group.lots.map((lot) => [lot.id, next])));
    setOrgPending(true);
    try {
      const results = await Promise.all(
        group.lots.map((lot) =>
          fetch(`/api/inventory/items/${lot.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ op: "setOrgVisible", orgVisible: next }),
          }),
        ),
      );
      if (results.some((res) => !res.ok)) setOrgVisible(before);
    } catch {
      setOrgVisible(before);
    } finally {
      setOrgPending(false);
    }
  };

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-nexus-accent/12 bg-nexus-shade-26 p-4 pb-2.5 transition-colors hover:border-nexus-accent/35">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="line-clamp-2 text-sm font-semibold break-words text-nexus-bright">
            {group.name}
          </h3>
          <p className="mt-1 text-xs text-nexus-dim">
            {multi && <>{t("lotsCount", { count: group.lots.length })} · </>}
            {t("updatedAt", { date: date.format(new Date(latest.updatedAt)) })}
          </p>
        </div>
        <p className="shrink-0 text-right leading-none whitespace-nowrap">
          <span className="font-mono text-xl font-bold tracking-tight text-nexus-accent tabular-nums">
            ×{number.format(total)}
          </span>
          {group.unit && (
            <span className="ml-1 text-xs font-semibold text-nexus-dim">
              {group.unit}
            </span>
          )}
        </p>
      </header>

      {!multi && active.description && (
        <p className="line-clamp-2 text-xs text-nexus-tint-77">
          {active.description}
        </p>
      )}

      <ul className="space-y-0.5">
        {group.lots.map((lot) => {
          const inPackage = packaged.get(lot.id);
          const detail = (
            <>
              {lot.quality != null ? (
                <QualityBadge quality={lot.quality} />
              ) : (
                <span className="text-xs text-nexus-dim">{t("noQuality")}</span>
              )}
              {lot.reserved !== undefined && (
                <span
                  className="flex items-center gap-1 text-xs text-amber-300"
                  title={t("reservedInParcel", {
                    quantity: number.format(
                      toDisplayQty(lot.reserved, lot.unit),
                    ),
                  })}
                >
                  <PaperAirplaneIcon className="size-3.5" aria-hidden />
                  <span className="sr-only">
                    {t("reservedInParcel", {
                      quantity: number.format(
                        toDisplayQty(lot.reserved, lot.unit),
                      ),
                    })}
                  </span>
                </span>
              )}
              {inPackage !== undefined && (
                <span
                  className="flex items-center gap-1 text-xs text-nexus-accent"
                  title={t("inPackage", {
                    quantity: number.format(toDisplayQty(inPackage, lot.unit)),
                  })}
                >
                  <ArchiveBoxIcon className="size-3.5" aria-hidden />
                  <span className="sr-only">
                    {t("inPackage", {
                      quantity: number.format(
                        toDisplayQty(inPackage, lot.unit),
                      ),
                    })}
                  </span>
                </span>
              )}
              <LotSaleBadge lot={lot} />
              <span className="flex-1" />
              {multi && (
                <span className="font-mono text-[13px] font-semibold text-nexus-fg tabular-nums">
                  ×{number.format(toDisplayQty(lot.quantity, lot.unit))}
                </span>
              )}
            </>
          );

          return (
            <li
              key={lot.id}
              className={cn(
                "-mx-1.5 flex min-h-8 items-center gap-1 rounded-lg px-1.5",
                multi && lot.id === active.id && "bg-nexus-accent/8",
              )}
            >
              {multi ? (
                <button
                  type="button"
                  onClick={() => setActiveId(lot.id)}
                  aria-pressed={lot.id === active.id}
                  title={t("lotSelect")}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left"
                >
                  {detail}
                </button>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-2 py-1">
                  {detail}
                </div>
              )}
              <AdjustQuantityPopover
                item={lot}
                mode="remove"
                onUpdated={onRefresh}
              />
              <AdjustQuantityPopover
                item={lot}
                mode="add"
                onUpdated={onRefresh}
              />
            </li>
          );
        })}
      </ul>

      <footer className="mt-auto flex items-center gap-0.5 border-t border-nexus-accent/10 pt-2">
        <label className="flex flex-1 cursor-pointer items-center gap-2 text-[13px] text-nexus-fg">
          <input
            type="checkbox"
            checked={allVisible}
            ref={(el) => {
              if (el) el.indeterminate = someVisible && !allVisible;
            }}
            disabled={orgPending}
            onChange={handleToggleOrgVisible}
            className="size-3.5 accent-nexus-accent"
          />
          {t("orgVisibleShort")}
        </label>
        <AddToPackagePopover
          item={active}
          onAdd={(qty) => onAddToPackage(active, qty)}
        />
        <SellLotButton lot={active} onSold={onRefresh} />
        <MoveItemPopover item={active} onUpdated={onRefresh} />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={ICON_BUTTON}
          title={t("actionEdit")}
          aria-label={t("actionEdit")}
          onClick={() => setEditing(active)}
        >
          <PencilIcon className="size-3.5" />
        </Button>
        <DeleteConfirmPopover item={active} onDeleted={onRefresh} />
      </footer>

      {editing && (
        <EditItemDialog
          item={editing}
          onClose={() => setEditing(null)}
          onUpdated={() => {
            onRefresh();
            setEditing(null);
          }}
        />
      )}
    </article>
  );
}
