import "server-only";

import { ObjectId, type ClientSession } from "mongodb";
import db from "@/lib/db";
import { roundQty } from "@/lib/utils";

/**
 * Ce qui est déjà promis d'un lot d'inventaire, quel que soit l'engagement :
 * les colis en attente et les commandes confirmées, dans tous les magasins où
 * il est en vente. Le lot lui-même ne porte aucun compteur : ces réservations
 * se lisent là où elles sont prises, et tombent donc avec elles (un colis
 * expiré, une commande annulée).
 */
export type LotReservation = {
  /** Promis par des colis en attente. */
  parcels: number;
  /** Réservé par les commandes confirmées, par annonce. */
  listings: Map<string, number>;
};

function toObjectIds(ids: Iterable<string>): ObjectId[] {
  return [...ids].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
}

/** Les réservations de ces lots ; un lot absent de la réponse est libre. */
export async function lotReservations(
  lotIds: string[],
  session?: ClientSession,
): Promise<Map<string, LotReservation>> {
  const result = new Map<string, LotReservation>();
  if (lotIds.length === 0) return result;
  const wanted = new Set(lotIds);
  const of = (id: string) => {
    let entry = result.get(id);
    if (!entry) result.set(id, (entry = { parcels: 0, listings: new Map() }));
    return entry;
  };

  // L'une après l'autre : une transaction ne lit pas en parallèle.
  const parcels = await db
    .db()
    .collection<{ items: { itemId: string; quantity: number }[] }>("parcels")
    .find(
      {
        status: "pending",
        expiresAt: { $gt: new Date() },
        "items.itemId": { $in: [...wanted] },
      },
      { projection: { items: 1 }, session },
    )
    .toArray();
  for (const parcel of parcels) {
    for (const item of parcel.items) {
      if (!wanted.has(item.itemId)) continue;
      const entry = of(item.itemId);
      entry.parcels = roundQty(entry.parcels + item.quantity);
    }
  }

  const listings = await db
    .db()
    .collection<{ id: string; inventoryItemId: string; reserved: number }>(
      "shopItems",
    )
    .find(
      { inventoryItemId: { $in: [...wanted] }, reserved: { $gt: 0 } },
      { projection: { id: 1, inventoryItemId: 1, reserved: 1 }, session },
    )
    .toArray();
  for (const listing of listings) {
    of(listing.inventoryItemId).listings.set(listing.id, listing.reserved);
  }
  return result;
}

/** Le total promis d'un lot, sans compter une annonce si on la donne. */
export function totalReserved(
  reservation: LotReservation | undefined,
  exceptListingId?: string,
): number {
  if (!reservation) return 0;
  let total = reservation.parcels;
  for (const [listingId, reserved] of reservation.listings) {
    if (listingId !== exceptListingId) total += reserved;
  }
  return roundQty(total);
}

/**
 * Fait passer l'une après l'autre les transactions qui réservent sur les mêmes
 * lots. Sans écriture commune, deux d'entre elles liraient le même disponible
 * et promettraient chacune la même part. À appeler avant de lire.
 */
export async function lockLots(
  lotIds: string[],
  session: ClientSession,
): Promise<void> {
  const ids = toObjectIds(lotIds);
  if (ids.length === 0) return;
  await db
    .db()
    .collection("inventoryItems")
    .updateMany({ _id: { $in: ids } }, { $inc: { reservationRev: 1 } }, { session });
}
