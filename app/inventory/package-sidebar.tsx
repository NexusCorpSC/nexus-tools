"use client";

import { FormEvent, useState } from "react";
import { useTranslations } from "next-intl";
import { Location } from "@/types/inventory";
import {
  ArchiveBoxIcon,
  ArrowsRightLeftIcon,
  PaperAirplaneIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { packageOperate, sendParcel } from "./actions";
import type { ParcelView } from "@/lib/parcels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { type PackageItem, availableOf } from "./grouping";
import { LocationCombobox } from "./location-combobox";

// ─── PackageSidebar ───────────────────────────────────────────────────────────

export function PackageSidebar({
  items,
  onUpdate,
  onRefresh,
  onSent,
}: {
  items: PackageItem[];
  onUpdate: (items: PackageItem[]) => void;
  onRefresh: () => void;
  /** The package became a parcel: its code is to be shown. */
  onSent: (parcel: ParcelView) => void;
}) {
  const t = useTranslations("Inventory");
  const tParcels = useTranslations("Parcels");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveLocation, setMoveLocation] = useState<Location | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRemoveItem = (itemId: string) =>
    onUpdate(items.filter((pi) => pi.item.id !== itemId));

  const handleUpdateQty = (itemId: string, qty: number) =>
    onUpdate(
      items.map((pi) =>
        pi.item.id === itemId ? { ...pi, quantity: qty } : pi,
      ),
    );

  const handleSend = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const result = await sendParcel(
        items.map((pi) => ({ itemId: pi.item.id, quantity: pi.quantity })),
      );
      if (!result.ok) {
        setError(
          tParcels(`error_${result.error}`, { item: result.item ?? "" }),
        );
        return;
      }
      onUpdate([]);
      onRefresh();
      onSent(result.parcel);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const result = await packageOperate(
        items.map((pi) => ({ itemId: pi.item.id, quantity: pi.quantity })),
        { type: "delete" },
      );
      if (!result.ok) {
        setError(result.error || t("errorGeneric"));
        return;
      }
      onUpdate([]);
      onRefresh();
      setDeleteOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMove = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveLocation) {
      setError(t("errorLocationRequired"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await packageOperate(
        items.map((pi) => ({ itemId: pi.item.id, quantity: pi.quantity })),
        { type: "move", locationId: moveLocation.id },
      );
      if (!result.ok) {
        setError(result.error || t("errorGeneric"));
        return;
      }
      onUpdate([]);
      onRefresh();
      setMoveOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside className="w-72 shrink-0 sticky top-4 rounded-xl border border-nexus-accent/25 bg-nexus-shade-26 p-4 space-y-3 shadow-lg shadow-black/20">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ArchiveBoxIcon className="size-5 text-nexus-accent" />
          <h2 className="font-semibold text-nexus-bright">{t("packageTitle")}</h2>
          <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-nexus-accent/15 text-nexus-accent">
            {items.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onUpdate([])}
          className="text-xs text-nexus-dim hover:text-nexus-bright transition-colors"
        >
          {t("packageClear")}
        </button>
      </div>

      {/* Items */}
      <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
        {items.map((pi) => (
          <div
            key={pi.item.id}
            className="flex items-center gap-2 text-sm py-1.5 border-b border-nexus-accent/10 last:border-0"
          >
            <div className="flex-1 min-w-0">
              <p className="truncate font-medium text-xs text-nexus-bright">
                {pi.item.name}
                {pi.item.quality != null && (
                  <span className="ml-1.5 text-nexus-dim">
                    Q{pi.item.quality}
                  </span>
                )}
              </p>
              {pi.item.location && (
                <p className="text-xs text-nexus-dim truncate">
                  {pi.item.location.name}
                </p>
              )}
            </div>
            <Input
              type="number"
              min={0.001}
              max={availableOf(pi.item)}
              step="any"
              value={pi.quantity}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!isNaN(v) && v > 0) handleUpdateQty(pi.item.id, v);
              }}
              className="w-16 h-7 text-xs px-2"
            />
            {pi.item.unit && (
              <span className="text-xs text-nexus-dim shrink-0">
                {pi.item.unit}
              </span>
            )}
            <button
              type="button"
              onClick={() => handleRemoveItem(pi.item.id)}
              aria-label={t("packageRemoveItem")}
              className="text-nexus-dim hover:text-red-300 transition-colors shrink-0"
            >
              <XMarkIcon className="size-4" />
            </button>
          </div>
        ))}
      </div>

      {error && <p className="text-xs text-red-300">{error}</p>}

      {/* Actions */}
      <div className="space-y-2 pt-2 border-t border-nexus-accent/15">
        {/* Send to another player */}
        <Button
          type="button"
          size="sm"
          className="w-full"
          disabled={submitting}
          onClick={handleSend}
        >
          <PaperAirplaneIcon className="size-4 mr-1.5" />
          {tParcels("send")}
        </Button>
        <p className="text-xs text-nexus-dim">{tParcels("sendHint")}</p>

        {/* Delete */}
        <Popover
          open={deleteOpen}
          onOpenChange={(v) => {
            setDeleteOpen(v);
            if (!v) setError(null);
          }}
        >
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="w-full text-red-300 hover:text-red-200 hover:border-red-300/60"
            >
              <TrashIcon className="size-4 mr-1.5" />
              {t("packageDelete")}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-3" align="center">
            <p className="text-sm font-medium mb-1">
              {t("packageDeleteConfirmTitle")}
            </p>
            <p className="text-xs mb-3">
              {t("packageDeleteConfirmDescription")}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => setDeleteOpen(false)}
              >
                {t("cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="flex-1"
                disabled={submitting}
                onClick={handleDelete}
              >
                {submitting ? t("saving") : t("confirm")}
              </Button>
            </div>
          </PopoverContent>
        </Popover>

        {/* Move */}
        <Popover
          open={moveOpen}
          onOpenChange={(v) => {
            setMoveOpen(v);
            if (!v) {
              setMoveLocation(null);
              setError(null);
            }
          }}
        >
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="w-full">
              <ArrowsRightLeftIcon className="size-4 mr-1.5" />
              {t("packageMove")}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-3" align="center">
            <p className="text-sm font-medium mb-2">{t("packageMoveTitle")}</p>
            <form onSubmit={handleMove} className="space-y-2">
              <LocationCombobox
                value={moveLocation}
                onChange={setMoveLocation}
                placeholder={t("fieldLocationPlaceholder")}
              />
              {error && <p className="text-xs text-red-300">{error}</p>}
              <Button
                type="submit"
                size="sm"
                className="w-full"
                disabled={submitting}
              >
                {submitting ? t("saving") : t("confirm")}
              </Button>
            </form>
          </PopoverContent>
        </Popover>
      </div>
    </aside>
  );
}
