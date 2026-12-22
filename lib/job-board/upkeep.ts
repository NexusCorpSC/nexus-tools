/** Le renouvellement des contrats et la libération des promesses, faits à la lecture. */
import "server-only";
import { ObjectId } from "bson";
import {
  DAY_MS,
  MAINTAIN_EVERY_MS,
  contracts,
  deliveries,
  parts,
} from "@/lib/job-board/store";
import { notify } from "@/lib/job-board/notices";

// ─── Entretien : récurrence et promesses libérées ────────────────────────────

const lastMaintained = new Map<string, number>();

/**
 * Renouvelle les contrats récurrents dont le cycle est fini et libère les
 * promesses restées sans livraison. Appelé à la lecture ; une écriture
 * conditionnelle par contrat, pour que deux lectures simultanées ne
 * renouvellent pas deux fois.
 */
export async function maintain(orgId: string) {
  const now = Date.now();
  if ((lastMaintained.get(orgId) ?? 0) > now - MAINTAIN_EVERY_MS) return;
  lastMaintained.set(orgId, now);
  await Promise.all([
    renewDue(orgId, new Date(now)),
    releaseIdle(orgId, new Date(now)),
  ]);
}

async function renewDue(orgId: string, now: Date) {
  const due = await contracts()
    .find({
      orgId,
      status: { $ne: "CLOSED" },
      "recurrence.nextAt": { $lte: now },
    })
    .limit(50)
    .toArray();
  for (const doc of due) {
    const recurrence = doc.recurrence!;
    const period = recurrence.periodDays * DAY_MS;
    const behind =
      Math.floor((now.getTime() - recurrence.nextAt.getTime()) / period) + 1;
    const shift = behind * period;
    const cycle = doc.cycle + 1;
    const slots = doc.slots?.map((slot) => ({
      id: slot.id,
      start: new Date(slot.start.getTime() + shift),
      end: new Date(slot.end.getTime() + shift),
      ...(recurrence.carryOver && slot.takenBy
        ? { takenBy: slot.takenBy }
        : {}),
    }));
    const renewed = await contracts().updateOne(
      { _id: doc._id, "recurrence.nextAt": recurrence.nextAt },
      {
        $set: {
          "recurrence.nextAt": new Date(recurrence.nextAt.getTime() + shift),
          cycle,
          status: "OPEN",
          ...(slots && { slots }),
          updatedAt: now,
        },
      },
    );
    if (renewed.modifiedCount === 0) continue;
    if (recurrence.carryOver) {
      await parts().updateMany(
        { contractId: doc.id, cycle: doc.cycle, status: "ACTIVE" },
        { $set: { cycle, lastActivityAt: now, updatedAt: now } },
      );
    } else {
      await parts().updateMany(
        { contractId: doc.id, cycle: doc.cycle, status: "ACTIVE" },
        { $set: { status: "RELEASED", updatedAt: now } },
      );
    }
  }
}

async function releaseIdle(orgId: string, now: Date) {
  const idle = await parts()
    .find({ orgId, status: "ACTIVE", releaseAt: { $lte: now } })
    .limit(100)
    .toArray();
  for (const part of idle) {
    // Une livraison en attente garde l'engagement : le validateur n'a pas encore tranché.
    const waiting = await deliveries().countDocuments({
      contractId: part.contractId,
      userId: part.userId,
      cycle: part.cycle,
      status: "PENDING",
    });
    if (waiting > 0) continue;
    const released = await parts().updateOne(
      { _id: part._id, status: "ACTIVE" },
      { $set: { status: "RELEASED", updatedAt: now } },
    );
    if (released.modifiedCount === 0) continue;
    await freeSlotsOf(part.contractId, part.userId);
    const doc = await contracts().findOne({ id: part.contractId });
    if (doc) {
      await notify([part.userId], {
        type: "released",
        orgId: doc.orgId,
        contractId: doc.id,
        actorName: doc.createdBy.name,
        summary: doc.title,
      });
    }
  }
}

export async function freeSlotsOf(contractId: string, userId: ObjectId) {
  await contracts().updateOne(
    { id: contractId, "slots.takenBy.id": userId },
    { $unset: { "slots.$[slot].takenBy": "" } },
    { arrayFilters: [{ "slot.takenBy.id": userId }] },
  );
}
