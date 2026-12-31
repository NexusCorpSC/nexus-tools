"use client";

import { FormEvent, useState } from "react";
import { useTranslations } from "next-intl";
import { InventoryItemWithLocation, Location } from "@/types/inventory";
import { BuildingOffice2Icon } from "@heroicons/react/24/outline";
import { ItemNameCombobox } from "./item-name-combobox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LocationCombobox } from "./location-combobox";

// ─── ItemFormFields ───────────────────────────────────────────────────────────
// Shared form body used by AddItemDialog and EditItemDialog

function ItemFormFields({
  name,
  setName,
  description,
  setDescription,
  quality,
  setQuality,
  quantity,
  setQuantity,
  unit,
  setUnit,
  location,
  setLocation,
  heldNames,
}: {
  name: string;
  setName: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  quality: string;
  setQuality: (v: string) => void;
  quantity: string;
  setQuantity: (v: string) => void;
  unit: string;
  setUnit: (v: string) => void;
  location: Location | null;
  setLocation: (v: Location) => void;
  /** Names of what the reader already holds, offered first. */
  heldNames?: string[];
}) {
  const t = useTranslations("Inventory");
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="item-name">{t("fieldName")}</Label>
        <ItemNameCombobox
          id="item-name"
          required
          value={name}
          held={heldNames}
          onChange={setName}
          placeholder={t("fieldNamePlaceholder")}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="item-description">
          {t("fieldDescription")}{" "}
          <span className=" font-normal">({t("optional")})</span>
        </Label>
        <Textarea
          id="item-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          placeholder={t("fieldDescriptionPlaceholder")}
        />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="item-quality">
            {t("fieldQuality")}{" "}
            <span className=" font-normal text-xs">({t("optional")})</span>
          </Label>
          <Input
            id="item-quality"
            type="number"
            min={0}
            step={1}
            value={quality}
            onChange={(e) => setQuality(e.target.value)}
            placeholder="0"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="item-quantity">{t("fieldQuantity")}</Label>
          <Input
            id="item-quantity"
            type="number"
            min={0}
            step="any"
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="1"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="item-unit">
            {t("fieldUnit")}{" "}
            <span className=" font-normal text-xs">({t("optional")})</span>
          </Label>
          <Input
            id="item-unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder={t("fieldUnitPlaceholder")}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>{t("fieldLocation")}</Label>
        <LocationCombobox
          value={location}
          onChange={setLocation}
          placeholder={t("fieldLocationPlaceholder")}
        />
      </div>
    </>
  );
}

// ─── AddItemDialog ────────────────────────────────────────────────────────────

export function AddItemDialog({
  open,
  onClose,
  onCreated,
  heldNames,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  heldNames: string[];
}) {
  const t = useTranslations("Inventory");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [quality, setQuality] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [location, setLocation] = useState<Location | null>(null);
  const [orgVisible, setOrgVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setName("");
    setDescription("");
    setQuality("");
    setQuantity("");
    setUnit("");
    setLocation(null);
    setOrgVisible(false);
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!location) {
      setError(t("errorLocationRequired"));
      return;
    }

    const parsedQuantity = parseFloat(quantity);
    if (isNaN(parsedQuantity)) {
      setError(t("errorQuantityInvalid"));
      return;
    }

    const parsedQuality =
      quality.trim() !== "" ? parseInt(quality, 10) : undefined;
    if (
      parsedQuality !== undefined &&
      (isNaN(parsedQuality) || parsedQuality < 0)
    ) {
      setError(t("errorQualityInvalid"));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/inventory/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          quality: parsedQuality,
          quantity: parsedQuantity,
          unit: unit.trim() || undefined,
          locationId: location.id,
          orgVisible,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || t("errorGeneric"));
        return;
      }

      onCreated();
      handleClose();
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("addItemTitle")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <ItemFormFields
            name={name}
            setName={setName}
            description={description}
            setDescription={setDescription}
            quality={quality}
            setQuality={setQuality}
            quantity={quantity}
            setQuantity={setQuantity}
            unit={unit}
            setUnit={setUnit}
            location={location}
            setLocation={setLocation}
            heldNames={heldNames}
          />

          <button
            type="button"
            onClick={() => setOrgVisible((v) => !v)}
            aria-pressed={orgVisible}
            className={`w-full flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
              orgVisible
                ? "border-nexus-accent/60 bg-nexus-accent/12 text-nexus-bright"
                : "border-nexus-accent/15 hover:bg-nexus-accent/5 text-nexus-dim"
            }`}
          >
            <div className="flex items-center gap-2">
              <BuildingOffice2Icon className="size-4 shrink-0" />
              <span className="font-medium">{t("fieldOrgVisible")}</span>
            </div>
            <span
              className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent transition-colors ${
                orgVisible ? "bg-nexus-accent" : "bg-nexus-accent/20"
              }`}
            >
              <span
                className={`pointer-events-none block h-4 w-4 rounded-full bg-nexus-deep shadow-sm transition-transform ${
                  orgVisible ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </span>
          </button>

          {error && <p className="text-sm text-red-300">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t("saving") : t("addItemConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── EditItemDialog ───────────────────────────────────────────────────────────

export function EditItemDialog({
  item,
  onClose,
  onUpdated,
}: {
  item: InventoryItemWithLocation;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const t = useTranslations("Inventory");
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description ?? "");
  const [quality, setQuality] = useState(
    item.quality !== undefined && item.quality !== null
      ? String(item.quality)
      : "",
  );
  const [quantity, setQuantity] = useState(String(item.quantity));
  const [unit, setUnit] = useState(item.unit ?? "");
  const [location, setLocation] = useState<Location | null>(
    item.location ?? null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!location) {
      setError(t("errorLocationRequired"));
      return;
    }
    const parsedQuantity = parseFloat(quantity);
    if (isNaN(parsedQuantity)) {
      setError(t("errorQuantityInvalid"));
      return;
    }
    const parsedQuality =
      quality.trim() !== "" ? parseInt(quality, 10) : undefined;
    if (
      parsedQuality !== undefined &&
      (isNaN(parsedQuality) || parsedQuality < 0)
    ) {
      setError(t("errorQualityInvalid"));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/inventory/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          op: "update",
          name: name.trim(),
          description: description.trim() || undefined,
          quality: parsedQuality,
          quantity: parsedQuantity,
          unit: unit.trim() || undefined,
          locationId: location.id,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        setError(data.error || t("errorGeneric"));
        return;
      }
      onUpdated();
      onClose();
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("editItemTitle")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <ItemFormFields
            name={name}
            setName={setName}
            description={description}
            setDescription={setDescription}
            quality={quality}
            setQuality={setQuality}
            quantity={quantity}
            setQuantity={setQuantity}
            unit={unit}
            setUnit={setUnit}
            location={location}
            setLocation={setLocation}
          />
          {error && <p className="text-sm text-red-300">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t("saving") : t("editItemConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
