"use client";

import { InventoryItemWithLocation, Location } from "@/types/inventory";
import { roundQty } from "@/lib/utils";
import { displayUnit, lotGroupKey, toDisplayQty } from "@/lib/units";

export type PackageItem = {
  item: InventoryItemWithLocation;
  quantity: number;
};

/**
 * What of a lot a new parcel may still take: not what one waiting holds.
 * Never below zero — the lot may have been used after a parcel was sealed.
 */
export function availableOf(item: InventoryItemWithLocation) {
  return Math.max(0, roundQty(item.quantity - (item.reserved ?? 0)));
}

// ─── Grouping ─────────────────────────────────────────────────────────────────

/**
 * The same thing held at the same place, in the same unit: one card. Each
 * quality stays its own lot inside it — Sadaryx at 688, 510 and 256 is one
 * card of three lots, not three cards that look alike. Units of one measure
 * count as one: lots in cSCU and in SCU make one card, shown in SCU.
 */
export type ItemGroup<
  T extends InventoryItemWithLocation = InventoryItemWithLocation,
> = {
  key: string;
  name: string;
  /** The unit shown: each lot's quantity is converted to it. */
  unit?: string;
  lots: T[];
};

export type LocationSection<
  T extends InventoryItemWithLocation = InventoryItemWithLocation,
> = {
  key: string;
  location: Location | null;
  groups: ItemGroup<T>[];
  /** Cards, not lots: what the reader sees. */
  count: number;
  /** Sum of what is counted in SCU there, when anything is. */
  scu: number;
};

const NO_LOCATION = "none";

function locationKey(item: InventoryItemWithLocation) {
  return item.location?.id ?? NO_LOCATION;
}

export function groupByLocation<T extends InventoryItemWithLocation>(
  items: T[],
): LocationSection<T>[] {
  const sections = new Map<string, LocationSection<T>>();

  for (const item of items) {
    const key = locationKey(item);
    let section = sections.get(key);
    if (!section) {
      section = { key, location: item.location, groups: [], count: 0, scu: 0 };
      sections.set(key, section);
    }
    const { unit } = displayUnit(item.unit);
    if (unit === "SCU") {
      section.scu += toDisplayQty(item.quantity, item.unit);
    }

    const groupKey = lotGroupKey(item.name, item.unit);
    let group = section.groups.find((g) => g.key === groupKey);
    if (!group) {
      group = { key: groupKey, name: item.name, unit, lots: [] };
      section.groups.push(group);
      section.count += 1;
    }
    group.lots.push(item);
  }

  for (const section of sections.values()) {
    for (const group of section.groups) {
      group.lots.sort((a, b) => (b.quality ?? -1) - (a.quality ?? -1));
    }
  }

  // Places by name; a missing place last.
  return [...sections.values()].sort((a, b) => {
    if (!a.location) return 1;
    if (!b.location) return -1;
    return a.location.name.localeCompare(b.location.name);
  });
}
