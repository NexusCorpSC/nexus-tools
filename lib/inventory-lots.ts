import "server-only";

import { ObjectId, type ClientSession } from "mongodb";
import db from "@/lib/db";
import { inTransaction } from "@/lib/transaction";

/**
 * Les mouvements de quantité sur les lots d'un inventaire. Le calcul se fait
 * dans la base, jamais sur une valeur lue avant : deux actions simultanées
 * (site, app, colis, commande) s'additionnent au lieu de s'écraser.
 */

/** En dessous, une quantité est une erreur d'arrondi, plus du stock. */
const EPSILON = 1e-9;

type Lot = {
  _id: ObjectId;
  name: string;
  description?: string;
  quality?: number;
  quantity: number;
  unit?: string;
  locationId: string;
  userId: string;
  orgVisible?: boolean;
  updatedAt: string;
};

const lots = () => db.db().collection<Lot>("inventoryItems");

export type LotEntry = { itemId: string; quantity: number };
export type LotOperation =
  | { type: "delete" }
  | { type: "move"; locationId: string };

/** `quantity` plus `delta`, arrondie comme `roundQty` (dix décimales). */
const added = (delta: number) => ({
  $round: [{ $add: ["$quantity", delta] }, 10],
});

/**
 * Retire une quantité d'un lot, au plus ce qu'il contient ; vidé, il disparaît
 * de l'inventaire. Rend le lot tel qu'il était, ou `null` s'il n'existe pas.
 */
export async function takeFromLot(
  userId: string,
  lotId: string,
  quantity: number,
  session?: ClientSession,
): Promise<Lot | null> {
  if (!ObjectId.isValid(lotId) || !(quantity > 0)) return null;
  const _id = new ObjectId(lotId);
  const before = await lots().findOneAndUpdate(
    { _id, userId },
    [
      {
        $set: {
          quantity: { $max: [0, added(-quantity)] },
          updatedAt: new Date().toISOString(),
        },
      },
    ],
    { returnDocument: "before", session },
  );
  if (!before) return null;
  // Regarni entre-temps, le lot reste : le filtre relit sa quantité.
  if (before.quantity - quantity <= EPSILON) {
    await lots().deleteOne(
      { _id, userId, quantity: { $lte: EPSILON } },
      { session },
    );
  }
  return before;
}

/**
 * Ajoute (ou retire, négatif) à un lot. Rend la nouvelle quantité, ou `null`
 * si le lot n'existe pas ou passerait sous zéro.
 */
export async function adjustLot(
  userId: string,
  lotId: string,
  delta: number,
): Promise<number | null> {
  if (!ObjectId.isValid(lotId) || !Number.isFinite(delta)) return null;
  const after = await lots().findOneAndUpdate(
    {
      _id: new ObjectId(lotId),
      userId,
      $expr: { $gte: [added(delta), 0] },
    },
    [{ $set: { quantity: added(delta), updatedAt: new Date().toISOString() } }],
    { returnDocument: "after" },
  );
  return after ? after.quantity : null;
}

/**
 * Range tout ou partie d'un lot ailleurs. Entier, c'est le même lot qui change
 * de lieu : ses annonces, ses colis et son partage le suivent. En partie, un
 * nouveau lot part avec les mêmes caractéristiques, et l'ancien garde ses
 * engagements.
 */
async function moveLot(
  userId: string,
  lotId: string,
  quantity: number,
  locationId: string,
  session: ClientSession,
): Promise<void> {
  if (!ObjectId.isValid(lotId)) return;
  const lot = await lots().findOne(
    { _id: new ObjectId(lotId), userId },
    { session },
  );
  if (!lot || lot.locationId === locationId) return;
  const updatedAt = new Date().toISOString();

  if (quantity >= lot.quantity - EPSILON) {
    await lots().updateOne(
      { _id: lot._id },
      { $set: { locationId, updatedAt } },
      { session },
    );
    return;
  }

  await takeFromLot(userId, lotId, quantity, session);
  await lots().insertOne(
    {
      _id: new ObjectId(),
      name: lot.name,
      ...(lot.description != null && { description: lot.description }),
      ...(lot.quality != null && { quality: lot.quality }),
      quantity,
      ...(lot.unit != null && { unit: lot.unit }),
      locationId,
      userId,
      orgVisible: lot.orgVisible === true,
      updatedAt,
    },
    { session },
  );
}

/** Retire ou déplace d'un coup les lots d'un paquet : tous, ou aucun. */
export async function operateOnLots(
  userId: string,
  entries: LotEntry[],
  op: LotOperation,
): Promise<void> {
  await inTransaction(async (session) => {
    for (const { itemId, quantity } of entries) {
      if (!(quantity > 0)) continue;
      if (op.type === "delete") {
        await takeFromLot(userId, itemId, quantity, session);
      } else {
        await moveLot(userId, itemId, quantity, op.locationId, session);
      }
    }
  });
}

/**
 * Une fabrication : les composants sortent de l'inventaire et l'objet y entre,
 * ensemble. Sans `output`, les composants sont seulement consommés.
 */
export async function craftFromLots(
  userId: string,
  entries: LotEntry[],
  output?: { locationId: string; name: string; quantity: number },
): Promise<void> {
  await inTransaction(async (session) => {
    for (const { itemId, quantity } of entries) {
      await takeFromLot(userId, itemId, quantity, session);
    }
    if (!output) return;
    await lots().insertOne(
      {
        _id: new ObjectId(),
        ...output,
        userId,
        updatedAt: new Date().toISOString(),
      },
      { session },
    );
  });
}
