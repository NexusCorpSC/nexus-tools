"use client";

import { FormEvent, useState } from "react";
import { useTranslations } from "next-intl";
import { InventoryItemWithLocation, Location } from "@/types/inventory";
import {
  ArchiveBoxIcon,
  ArrowsRightLeftIcon,
  MinusIcon,
  PlusIcon,
  TrashIcon,
} from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";
import { fromDisplayQty, toDisplayQty } from "@/lib/units";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LocationCombobox } from "./location-combobox";
import { availableOf } from "./grouping";

// ─── Types ───────────────────────────────────────────────────────────────────

/** A small action next to a lot: quiet until pointed at. */
export const ICON_BUTTON =
  "size-7 rounded-md text-nexus-dim hover:bg-nexus-panel hover:text-nexus-bright";

// ─── AdjustQuantityPopover ────────────────────────────────────────────────────

export function AdjustQuantityPopover({
  item,
  mode,
  onUpdated,
}: {
  item: InventoryItemWithLocation;
  mode: "add" | "remove";
  onUpdated: () => void;
}) {
  const t = useTranslations("Inventory");
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = parseFloat(value);
    if (isNaN(parsed) || parsed <= 0) {
      setError(t("errorQuantityInvalid"));
      return;
    }
    // Typed in the unit the card shows; stored in the lot's own.
    const amount = fromDisplayQty(parsed, item.unit);
    const delta = mode === "add" ? amount : -amount;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/inventory/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "adjust", delta }),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error || t("errorGeneric"));
        return;
      }
      onUpdated();
      setOpen(false);
      setValue("");
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setSubmitting(false);
    }
  };

  const Icon = mode === "add" ? PlusIcon : MinusIcon;
  const label = mode === "add" ? t("actionAdd") : t("actionRemove");

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) {
          setValue("");
          setError(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={ICON_BUTTON}
          title={label}
        >
          <Icon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-3" align="end">
        <p className="text-sm font-medium mb-2">{label}</p>
        <form onSubmit={handleSubmit} className="space-y-2">
          <Input
            type="number"
            min={0.001}
            step="any"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t("quantityDeltaPlaceholder")}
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
  );
}

// ─── MoveItemPopover ──────────────────────────────────────────────────────────

export function MoveItemPopover({
  item,
  onUpdated,
}: {
  item: InventoryItemWithLocation;
  onUpdated: () => void;
}) {
  const t = useTranslations("Inventory");
  const [open, setOpen] = useState(false);
  const [location, setLocation] = useState<Location | null>(
    item.location ?? null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (v: boolean) => {
    setOpen(v);
    if (v) {
      setLocation(item.location ?? null);
      setError(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!location) {
      setError(t("errorLocationRequired"));
      return;
    }
    if (location.id === item.locationId) {
      setOpen(false);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/inventory/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "move", locationId: location.id }),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error || t("errorGeneric"));
        return;
      }
      onUpdated();
      setOpen(false);
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={ICON_BUTTON}
          title={t("actionMove")}
        >
          <ArrowsRightLeftIcon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-3" align="end">
        <p className="text-sm font-medium mb-2">{t("actionMove")}</p>
        <form onSubmit={handleSubmit} className="space-y-2">
          <LocationCombobox
            value={location}
            onChange={setLocation}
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
  );
}

// ─── DeleteConfirmPopover ─────────────────────────────────────────────────────

export function DeleteConfirmPopover({
  item,
  onDeleted,
}: {
  item: InventoryItemWithLocation;
  onDeleted: () => void;
}) {
  const t = useTranslations("Inventory");
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleDelete = async () => {
    setSubmitting(true);
    try {
      await fetch(`/api/inventory/items/${item.id}`, { method: "DELETE" });
      onDeleted();
      setOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(ICON_BUTTON, "hover:bg-red-400/10 hover:text-red-300")}
          title={t("actionDelete")}
        >
          <TrashIcon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-3" align="end">
        <p className="text-sm font-medium mb-1">{t("deleteConfirmTitle")}</p>
        <p className="text-xs mb-3">{t("deleteConfirmDescription")}</p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            onClick={() => setOpen(false)}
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
            {submitting ? t("saving") : t("deleteConfirmConfirm")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ─── AddToPackagePopover ─────────────────────────────────────────────────────

export function AddToPackagePopover({
  item,
  onAdd,
}: {
  item: InventoryItemWithLocation;
  onAdd: (quantity: number) => void;
}) {
  const t = useTranslations("Inventory");
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    // Left empty: the whole lot (what is still available) goes in.
    if (value.trim() === "") {
      const available = availableOf(item);
      if (available <= 0) {
        setError(
          item.reserved
            ? t("errorQuantityExceedsAvailable", { available: 0 })
            : t("errorQuantityExceedsStock"),
        );
        return;
      }
      onAdd(available);
      setOpen(false);
      setValue("");
      setError(null);
      return;
    }
    const parsed = parseFloat(value);
    if (isNaN(parsed) || parsed <= 0) {
      setError(t("errorQuantityInvalid"));
      return;
    }
    // Typed in the unit the card shows; the parcel counts in the lot's own.
    const amount = fromDisplayQty(parsed, item.unit);
    if (amount > availableOf(item)) {
      setError(
        item.reserved
          ? t("errorQuantityExceedsAvailable", {
              available: toDisplayQty(availableOf(item), item.unit),
            })
          : t("errorQuantityExceedsStock"),
      );
      return;
    }
    onAdd(amount);
    setOpen(false);
    setValue("");
    setError(null);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) {
          setValue("");
          setError(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={ICON_BUTTON}
          title={t("packageAdd")}
        >
          <ArchiveBoxIcon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-3" align="end">
        <p className="text-sm font-medium mb-2">{t("packageAdd")}</p>
        <form onSubmit={handleSubmit} className="space-y-2">
          <Input
            type="number"
            min={0.001}
            max={toDisplayQty(availableOf(item), item.unit)}
            step="any"
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t("packageQuantityPlaceholder")}
            aria-describedby={`package-all-hint-${item.id}`}
          />
          <p
            id={`package-all-hint-${item.id}`}
            className="text-xs text-muted-foreground"
          >
            {t("packageAllHint")}
          </p>
          {error && <p className="text-xs text-red-300">{error}</p>}
          <Button type="submit" size="sm" className="w-full">
            {t("confirm")}
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
