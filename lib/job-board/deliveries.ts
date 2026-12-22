/** Déclarer une livraison et la valider. */
import "server-only";
import { randomUUID } from "node:crypto";
import { ObjectId } from "bson";
import db from "@/lib/db";
import { takeFromLot as removeFromLot } from "@/lib/inventory-lots";
import { getNpsBodies } from "@/lib/places";
import { type Fix, systemPositionOf } from "@/lib/nps-geometry";
import { displayUnit, fromDisplayQty } from "@/lib/units";
import { roundQty } from "@/lib/utils";
import type { PlacePosition } from "@/types/places";
import {
  type ContractDelivery,
  MAX_DELIVERIES_PER_DAY,
  MAX_DELIVERY_NOTE,
  MAX_REFUSAL_REASON,
  PATROL_NEAR_KM,
  isDeliveryHow,
  rewardFor,
} from "@/types/job-board";
import {
  type Actor,
  ContractError,
  DAY_MS,
  type DbContract,
  type DbDelivery,
  MAX_FIXES,
  NEAR_DELIVERY_MS,
  canReview,
  contractFor,
  contracts,
  deliveries,
  invalid,
  isDuplicateKey,
  optionalNumber,
  optionalText,
  parts,
} from "@/lib/job-board/store";
import { optionalDate } from "@/lib/job-board/contracts";
import { checkTakeable, ensurePart, releaseAtFor } from "@/lib/job-board/parts";
import {
  type Lot,
  avatarsOf,
  inContractUnit,
  tallies,
  toDelivery,
} from "@/lib/job-board/read";
import { notify } from "@/lib/job-board/notices";

// ─── Livraisons ──────────────────────────────────────────────────────────────

export type DeliveryInput = {
  quantity?: number | string;
  quality?: number | string | null;
  how?: string;
  note?: string | null;
  inventoryItemId?: string | null;
  slotId?: string | null;
  proof?: {
    gameLog?: {
      missionTitle?: string;
      runId?: string | null;
      at?: string;
    } | null;
    patrol?: { start?: string; end?: string; fixes?: Fix[] } | null;
  } | null;
};

function distanceKm(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / 1000;
}

/** Les relevés d'une patrouille, rapprochés du lieu : ce qui aide le validateur. */
async function patrolProof(
  raw: NonNullable<NonNullable<DeliveryInput["proof"]>["patrol"]>,
  doc: DbContract,
): Promise<NonNullable<DbDelivery["proof"]>["patrol"]> {
  const start = optionalDate(raw.start, "proof.patrol.start");
  const end = optionalDate(raw.end, "proof.patrol.end");
  if (!start || !end || end < start)
    invalid("a patrol proof needs a start and an end");
  const fixes = Array.isArray(raw.fixes) ? raw.fixes.slice(0, MAX_FIXES) : [];
  const valid = fixes.filter(
    (fix) =>
      fix &&
      [fix.x, fix.y, fix.z, fix.at].every(
        (value) => typeof value === "number" && Number.isFinite(value),
      ),
  );
  const proof: NonNullable<NonNullable<DbDelivery["proof"]>["patrol"]> = {
    start,
    end,
    fixes: valid.length,
  };
  if (!doc.place || valid.length === 0) return proof;
  const place = await db
    .db()
    .collection("gameLocations")
    .findOne({ slug: doc.place.slug }, { projection: { position: 1 } });
  const position = place?.position as PlacePosition | undefined;
  if (!position) return proof;
  const bodies = position.body ? await getNpsBodies() : [];
  let nearest = Infinity;
  let near = 0;
  for (const fix of valid) {
    const at = systemPositionOf(position, bodies, fix.at);
    if (!at) continue;
    const km = distanceKm(fix, at);
    nearest = Math.min(nearest, km);
    if (km <= PATROL_NEAR_KM) near += 1;
  }
  if (Number.isFinite(nearest)) {
    proof.nearKm = Math.round(nearest * 10) / 10;
    proof.nearFixes = near;
  }
  return proof;
}

/** Déclare une livraison : elle attend le réceptionnaire, qui seul la fait compter. */
export async function declareDelivery(
  actor: Actor,
  id: string,
  input: DeliveryInput,
): Promise<ContractDelivery> {
  const { doc } = await contractFor(id, actor.id);
  checkTakeable(doc);
  const now = new Date();

  const counted = doc.kind === "collect";
  const quantity = counted
    ? optionalNumber(input.quantity, "quantity", { min: 0.01, max: doc.target })
    : (optionalNumber(input.quantity, "quantity", {
        min: 1,
        max: doc.target,
        integer: true,
      }) ?? 1);
  if (quantity === undefined) invalid("quantity is required");
  if (counted && !doc.unit && !Number.isInteger(quantity))
    invalid("a count of objects is a whole number");
  const quality = counted
    ? optionalNumber(input.quality, "quality", {
        min: 0,
        max: 1000,
        integer: true,
      })
    : undefined;
  if (
    doc.minQuality !== undefined &&
    quality !== undefined &&
    quality < doc.minQuality
  ) {
    invalid(`quality is below the contract's minimum of ${doc.minQuality}`);
  }
  const how = input.how ?? "deposit";
  if (!isDeliveryHow(how))
    invalid("how must be deposit, hand, parcel or other");
  const note = optionalText(input.note, "note", MAX_DELIVERY_NOTE);

  let lotName: string | undefined;
  let inventoryItemId: string | undefined;
  if (input.inventoryItemId) {
    if (!counted) invalid("only a collect takes an inventory lot");
    if (
      typeof input.inventoryItemId !== "string" ||
      !ObjectId.isValid(input.inventoryItemId)
    )
      invalid("unknown lot");
    const lot = await db
      .db()
      .collection("inventoryItems")
      .findOne(
        {
          _id: new ObjectId(input.inventoryItemId),
          userId: actor.id.toHexString(),
        },
        { projection: { name: 1, quantity: 1, unit: 1 } },
      );
    if (!lot) invalid("unknown lot");
    const available = inContractUnit(lot as unknown as Lot, doc.unit);
    if (available === null)
      invalid("this lot is not counted in the contract's unit");
    if (available < quantity)
      invalid("the lot holds less than the declared quantity");
    lotName = lot.name as string;
    inventoryItemId = input.inventoryItemId;
  }

  let slotId: string | undefined;
  if (doc.kind === "patrol" && doc.slots?.length) {
    if (
      typeof input.slotId !== "string" ||
      !doc.slots.some((slot) => slot.id === input.slotId)
    ) {
      invalid("slotId is required for this patrol");
    }
    slotId = input.slotId;
    const slot = doc.slots.find((one) => one.id === slotId)!;
    if (slot.takenBy && !slot.takenBy.id.equals(actor.id)) {
      throw new ContractError("slotTaken", 409, "this slot is someone else's");
    }
    const already = await deliveries().countDocuments({
      contractId: id,
      cycle: doc.cycle,
      slotId,
      status: { $in: ["PENDING", "VALIDATED"] },
    });
    if (already > 0)
      throw new ContractError(
        "slotTaken",
        409,
        "this slot is already declared",
      );
  }

  let gameLog: NonNullable<DbDelivery["proof"]>["gameLog"];
  if (input.proof?.gameLog) {
    const missionTitle = optionalText(
      input.proof.gameLog.missionTitle,
      "proof.gameLog.missionTitle",
      200,
    );
    const at = optionalDate(input.proof.gameLog.at, "proof.gameLog.at") ?? now;
    const runId = optionalText(
      input.proof.gameLog.runId,
      "proof.gameLog.runId",
      100,
    );
    if (missionTitle) gameLog = { missionTitle, ...(runId && { runId }), at };
  }
  const patrol =
    doc.kind === "patrol" && input.proof?.patrol
      ? await patrolProof(input.proof.patrol, doc)
      : undefined;

  // Une mission partagée en jeu compte une seule fois : un même identifiant de partie,
  // déjà déclaré sur ce contrat par un membre de l'équipe, est refusé.
  const runId = doc.kind === "mission" ? gameLog?.runId : undefined;
  if (runId) {
    const counted = await deliveries().findOne(
      { contractId: id, runId, status: { $in: ["PENDING", "VALIDATED"] } },
      { projection: { userName: 1 } },
    );
    if (counted) {
      throw new ContractError(
        "missionCounted",
        409,
        `this mission run was already declared by ${counted.userName}`,
      );
    }
  }

  const today = await deliveries().countDocuments({
    userId: actor.id,
    createdAt: { $gt: new Date(now.getTime() - DAY_MS) },
  });
  if (today >= MAX_DELIVERIES_PER_DAY) {
    throw new ContractError(
      "tooMany",
      429,
      `at most ${MAX_DELIVERIES_PER_DAY} deliveries a day`,
    );
  }

  if (doc.perPlayerCap !== undefined) {
    const mine = (await tallies([doc]))
      .get(doc.id)
      ?.byUser.get(String(actor.id));
    if (
      (mine?.validated ?? 0) + (mine?.pending ?? 0) + quantity >
      doc.perPlayerCap
    ) {
      throw new ContractError(
        "cap",
        409,
        `at most ${doc.perPlayerCap} per player`,
      );
    }
  }

  // Déclarer engage : un contrat individuel libre est pris, une équipe s'agrandit.
  const part = await ensurePart(actor, doc, {
    slotIds: slotId ? [slotId] : [],
  });

  // Sans identifiant de partie, deux déclarations de la même mission rapprochées
  // dans le temps sont signalées au validateur.
  let nearDelivery: DbDelivery["nearDelivery"];
  if (doc.kind === "mission" && !runId) {
    const around = gameLog?.at ?? now;
    const near = await deliveries().findOne(
      {
        contractId: id,
        userId: { $ne: actor.id },
        status: { $in: ["PENDING", "VALIDATED"] },
        createdAt: {
          $gt: new Date(around.getTime() - NEAR_DELIVERY_MS),
          $lt: new Date(around.getTime() + NEAR_DELIVERY_MS),
        },
      },
      { projection: { id: 1, userName: 1 } },
    );
    if (near) nearDelivery = { id: near.id, userName: near.userName };
  }

  const delivery: DbDelivery = {
    _id: new ObjectId(),
    id: randomUUID(),
    contractId: id,
    orgId: doc.orgId,
    cycle: doc.cycle,
    userId: actor.id,
    userName: actor.name,
    quantity: roundQty(quantity),
    ...(quality !== undefined && { quality }),
    how,
    ...(note && { note }),
    ...(inventoryItemId && { inventoryItemId, lotName }),
    ...(slotId && { slotId }),
    ...((gameLog || patrol) && {
      proof: { ...(gameLog && { gameLog }), ...(patrol && { patrol }) },
    }),
    ...(runId && { runId }),
    ...(nearDelivery && { nearDelivery }),
    status: "PENDING",
    createdAt: now,
    updatedAt: now,
  };
  try {
    await deliveries().insertOne(delivery);
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw new ContractError(
        "missionCounted",
        409,
        "this mission run was already declared",
      );
    }
    throw error;
  }
  await parts().updateOne(
    { _id: part._id },
    {
      $set: {
        lastActivityAt: now,
        updatedAt: now,
        ...(releaseAtFor(doc, now) && { releaseAt: releaseAtFor(doc, now) }),
      },
    },
  );
  if (!doc.receiver.id.equals(actor.id)) {
    await notify([doc.receiver.id], {
      type: "delivery",
      orgId: doc.orgId,
      contractId: id,
      deliveryId: delivery.id,
      actorName: actor.name,
      summary: doc.title,
      quantity: delivery.quantity,
    });
  }
  return toDelivery(delivery, await avatarsOf([actor.id]));
}

export type ReviewInput = {
  action?: "validate" | "refuse" | "pay" | "withdraw";
  quantity?: number | string | null;
  reason?: string | null;
};

/** Retire du lot du livreur ce qui a été validé. Sans effet si le lot a bougé entre-temps. */
async function takeFromLot(
  delivery: DbDelivery,
  doc: DbContract,
  quantity: number,
) {
  if (!delivery.inventoryItemId || !ObjectId.isValid(delivery.inventoryItemId))
    return;
  const items = db.db().collection("inventoryItems");
  const lot = await items.findOne(
    {
      _id: new ObjectId(delivery.inventoryItemId),
      userId: delivery.userId.toHexString(),
    },
    { projection: { quantity: 1, unit: 1 } },
  );
  if (!lot) return;
  const lotShown = displayUnit(lot.unit as string | undefined).unit;
  let delta: number;
  if (!doc.unit) {
    if (lotShown !== undefined) return;
    delta = quantity;
  } else {
    if (lotShown !== "SCU") return;
    const scu = doc.unit === "cSCU" ? quantity / 100 : quantity;
    delta = fromDisplayQty(scu, lot.unit as string | undefined);
  }
  await removeFromLot(
    delivery.userId.toHexString(),
    delivery.inventoryItemId,
    delta,
  );
}

/** Valide (en tout ou en partie), refuse, marque payée ou retire une livraison. */
export async function reviewDelivery(
  actor: Actor,
  deliveryId: string,
  input: ReviewInput,
): Promise<ContractDelivery> {
  const delivery = await deliveries().findOne({ id: deliveryId });
  if (!delivery) throw new ContractError("notFound", 404, "no such delivery");
  const { doc, isEditor } = await contractFor(delivery.contractId, actor.id);
  const now = new Date();
  const action = input.action;

  if (action === "withdraw") {
    if (!delivery.userId.equals(actor.id))
      throw new ContractError(
        "notYours",
        403,
        "only its author withdraws a delivery",
      );
    const updated = await deliveries().findOneAndUpdate(
      { _id: delivery._id, status: "PENDING" },
      { $set: { status: "WITHDRAWN", updatedAt: now } },
      { returnDocument: "after" },
    );
    if (!updated)
      throw new ContractError(
        "alreadyReviewed",
        409,
        "the delivery was already reviewed",
      );
    return toDelivery(updated, await avatarsOf([updated.userId]));
  }

  if (!canReview(doc, actor.id, isEditor)) {
    throw new ContractError(
      "notReviewer",
      403,
      "only the receiver or an editor reviews deliveries",
    );
  }
  if (!isEditor && delivery.userId.equals(actor.id)) {
    // Un réceptionnaire ne valide ni ne paie ses propres livraisons : un éditeur s'en charge.
    throw new ContractError(
      "notReviewer",
      403,
      "a receiver does not review their own deliveries",
    );
  }

  if (action === "pay") {
    const updated = await deliveries().findOneAndUpdate(
      { _id: delivery._id, status: "VALIDATED", paidAt: { $exists: false } },
      { $set: { paidAt: now, updatedAt: now } },
      { returnDocument: "after" },
    );
    if (!updated)
      throw new ContractError(
        "alreadyReviewed",
        409,
        "the delivery is not validated, or already paid",
      );
    await notify([updated.userId], {
      type: "paid",
      orgId: doc.orgId,
      contractId: doc.id,
      deliveryId,
      actorName: actor.name,
      summary: doc.title,
      ...(updated.reward !== undefined && { quantity: updated.reward }),
    });
    return toDelivery(updated, await avatarsOf([updated.userId]));
  }

  if (action === "refuse") {
    const reason = optionalText(input.reason, "reason", MAX_REFUSAL_REASON);
    if (!reason) invalid("a refusal needs a reason");
    const updated = await deliveries().findOneAndUpdate(
      { _id: delivery._id, status: "PENDING" },
      {
        $set: {
          status: "REFUSED",
          reason,
          reviewer: { id: actor.id, name: actor.name },
          reviewedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: "after" },
    );
    if (!updated)
      throw new ContractError(
        "alreadyReviewed",
        409,
        "the delivery was already reviewed",
      );
    await notify([updated.userId], {
      type: "refused",
      orgId: doc.orgId,
      contractId: doc.id,
      deliveryId,
      actorName: actor.name,
      summary: doc.title,
      reason,
    });
    return toDelivery(updated, await avatarsOf([updated.userId]));
  }

  if (action !== "validate")
    invalid("action must be validate, refuse, pay or withdraw");
  const quantity =
    optionalNumber(input.quantity, "quantity", {
      min: 0.01,
      max: delivery.quantity,
    }) ?? delivery.quantity;
  if (doc.kind !== "collect" && !Number.isInteger(quantity))
    invalid("quantity must be a whole number");
  const merit = Math.round(quantity * doc.meritPerUnit * 100) / 100;
  const reward = rewardFor(doc.reward, quantity, doc.target);
  const reason = optionalText(input.reason, "reason", MAX_REFUSAL_REASON);
  const updated = await deliveries().findOneAndUpdate(
    { _id: delivery._id, status: "PENDING" },
    {
      $set: {
        status: "VALIDATED",
        validatedQuantity: roundQty(quantity),
        merit,
        ...(reward !== undefined && { reward }),
        ...(reason && { reason }),
        reviewer: { id: actor.id, name: actor.name },
        reviewedAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" },
  );
  if (!updated)
    throw new ContractError(
      "alreadyReviewed",
      409,
      "the delivery was already reviewed",
    );
  await takeFromLot(updated, doc, quantity);
  await notify([updated.userId], {
    type: "validated",
    orgId: doc.orgId,
    contractId: doc.id,
    deliveryId,
    actorName: actor.name,
    summary: doc.title,
    quantity: roundQty(quantity),
    merit,
  });

  // Seul le validé remplit : atteint l'objectif, le contrat est rempli (et reste validable).
  if (updated.cycle === doc.cycle && doc.status === "OPEN") {
    const validated = (await tallies([doc])).get(doc.id)?.validated ?? 0;
    if (validated >= doc.target) {
      const filled = await contracts().updateOne(
        { _id: doc._id, status: "OPEN", cycle: doc.cycle },
        { $set: { status: "FILLED", updatedAt: now } },
      );
      if (filled.modifiedCount > 0) {
        const engaged = await parts().distinct("userId", {
          contractId: doc.id,
          cycle: doc.cycle,
          status: "ACTIVE",
        });
        const targets = [
          ...new Map(
            [...engaged, doc.createdBy.id].map((one) => [String(one), one]),
          ).values(),
        ].filter((one) => !one.equals(actor.id));
        await notify(targets, {
          type: "filled",
          orgId: doc.orgId,
          contractId: doc.id,
          actorName: actor.name,
          summary: doc.title,
        });
      }
    }
  }
  return toDelivery(updated, await avatarsOf([updated.userId]));
}
