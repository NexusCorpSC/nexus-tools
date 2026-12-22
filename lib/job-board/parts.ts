/** Prendre un contrat et le quitter. */
import "server-only";
import { ObjectId } from "bson";
import { roundQty } from "@/lib/utils";
import type { OrgContract } from "@/types/job-board";
import {
  type Actor,
  ContractError,
  DAY_MS,
  type DbContract,
  type DbPart,
  contractFor,
  contracts,
  invalid,
  isDuplicateKey,
  optionalNumber,
  parts,
} from "@/lib/job-board/store";
import { describe } from "@/lib/job-board/read";
import { freeSlotsOf } from "@/lib/job-board/upkeep";

export function checkTakeable(doc: DbContract) {
  if (doc.status !== "OPEN")
    throw new ContractError("closed", 409, "the contract is not open");
  if (!doc.recurrence && doc.dueAt && doc.dueAt.getTime() <= Date.now()) {
    throw new ContractError("closed", 409, "the contract has expired");
  }
}

export function releaseAtFor(doc: DbContract, from: Date): Date | undefined {
  if (doc.kind === "patrol" || doc.releaseAfterDays <= 0) return undefined;
  return new Date(from.getTime() + doc.releaseAfterDays * DAY_MS);
}

export type TakeInput = {
  promised?: number | string | null;
  slotIds?: string[] | null;
};

/** S'engage sur un contrat, ou met à jour sa promesse et ses créneaux. */
export async function takeContract(
  actor: Actor,
  id: string,
  input: TakeInput,
): Promise<OrgContract> {
  const { doc, org, isEditor } = await contractFor(id, actor.id);
  checkTakeable(doc);
  await ensurePart(actor, doc, input);
  const [described] = await describe(
    [(await contracts().findOne({ id }))!],
    actor.id,
    new Map([[doc.orgId, { name: org.name, editor: isEditor }]]),
    { withSupply: false },
  );
  return described;
}

export async function ensurePart(
  actor: Actor,
  doc: DbContract,
  input: TakeInput,
): Promise<DbPart> {
  const now = new Date();
  let promised = optionalNumber(input.promised, "promised", {
    min: 0,
    max: doc.target,
  });
  if (doc.mode === "solo") promised ??= doc.target;
  if (
    doc.perPlayerCap !== undefined &&
    promised !== undefined &&
    promised > doc.perPlayerCap
  ) {
    throw new ContractError(
      "cap",
      409,
      `at most ${doc.perPlayerCap} per player`,
    );
  }
  const slotIds = Array.isArray(input.slotIds)
    ? [
        ...new Set(
          input.slotIds.filter((one): one is string => typeof one === "string"),
        ),
      ]
    : [];
  if (slotIds.length > 0 && doc.kind !== "patrol")
    invalid("only a patrol has slots");
  for (const slotId of slotIds) {
    if (!doc.slots?.some((slot) => slot.id === slotId)) invalid("unknown slot");
  }

  let part = await parts().findOne({
    contractId: doc.id,
    cycle: doc.cycle,
    userId: actor.id,
    status: "ACTIVE",
  });
  if (!part) {
    // L'index « one_solo_taker » tranche deux prises simultanées ; ceci répond vite.
    if (doc.mode === "solo") {
      const other = await parts().countDocuments({
        contractId: doc.id,
        cycle: doc.cycle,
        status: "ACTIVE",
      });
      if (other > 0)
        throw new ContractError(
          "taken",
          409,
          "someone else took this contract",
        );
    }
    if (doc.mode === "team" && doc.maxParticipants !== undefined) {
      const count = await parts().countDocuments({
        contractId: doc.id,
        cycle: doc.cycle,
        status: "ACTIVE",
      });
      if (count >= doc.maxParticipants)
        throw new ContractError(
          "full",
          409,
          "the contract has all its participants",
        );
    }
    const created: DbPart = {
      _id: new ObjectId(),
      contractId: doc.id,
      orgId: doc.orgId,
      cycle: doc.cycle,
      userId: actor.id,
      userName: actor.name,
      promised: roundQty(promised ?? 0),
      slotIds: [],
      ...(doc.mode === "solo" && { solo: true as const }),
      status: "ACTIVE",
      lastActivityAt: now,
      ...(releaseAtFor(doc, now) && { releaseAt: releaseAtFor(doc, now) }),
      createdAt: now,
      updatedAt: now,
    };
    try {
      await parts().insertOne(created);
      if (doc.mode === "team" && doc.maxParticipants !== undefined) {
        // Deux engagements simultanés ont pu passer le compte : le dernier arrivé se retire.
        const after = await parts()
          .find(
            { contractId: doc.id, cycle: doc.cycle, status: "ACTIVE" },
            { projection: { _id: 1 } },
          )
          .sort({ createdAt: 1, _id: 1 })
          .toArray();
        if (
          after
            .slice(doc.maxParticipants)
            .some((one) => one._id.equals(created._id))
        ) {
          await parts().deleteOne({ _id: created._id });
          throw new ContractError(
            "full",
            409,
            "the contract has all its participants",
          );
        }
      }
    } catch (error) {
      if (error instanceof ContractError) throw error;
      if (!isDuplicateKey(error)) throw error;
      // Deux clics : l'engagement existe déjà. Pris par un autre : contrat individuel pris.
      const again = await parts().findOne({
        contractId: doc.id,
        cycle: doc.cycle,
        userId: actor.id,
        status: "ACTIVE",
      });
      if (!again)
        throw new ContractError(
          "taken",
          409,
          "someone else took this contract",
        );
      part = again;
    }
    part ??= created;
  } else if (promised !== undefined) {
    await parts().updateOne(
      { _id: part._id },
      { $set: { promised: roundQty(promised), updatedAt: now } },
    );
    part.promised = roundQty(promised);
  }

  const newSlots = slotIds.filter((slotId) => !part!.slotIds.includes(slotId));
  for (const slotId of newSlots) {
    const taken = await contracts().updateOne(
      {
        _id: doc._id,
        slots: { $elemMatch: { id: slotId, takenBy: { $exists: false } } },
      },
      {
        $set: {
          "slots.$[slot].takenBy": { id: actor.id, name: actor.name },
          updatedAt: now,
        },
      },
      { arrayFilters: [{ "slot.id": slotId }] },
    );
    if (taken.modifiedCount === 0)
      throw new ContractError("slotTaken", 409, "this slot is already taken");
    await parts().updateOne(
      { _id: part._id },
      { $addToSet: { slotIds: slotId }, $set: { updatedAt: now } },
    );
    part.slotIds.push(slotId);
  }
  return part;
}

/** Quitte un contrat : la promesse et les créneaux se libèrent, les livraisons restent. */
export async function leaveContract(
  actor: Actor,
  id: string,
  slotId?: string,
): Promise<void> {
  const { doc } = await contractFor(id, actor.id);
  const now = new Date();
  if (slotId) {
    await contracts().updateOne(
      { _id: doc._id },
      { $unset: { "slots.$[slot].takenBy": "" }, $set: { updatedAt: now } },
      { arrayFilters: [{ "slot.id": slotId, "slot.takenBy.id": actor.id }] },
    );
    await parts().updateOne(
      { contractId: id, userId: actor.id, status: "ACTIVE" },
      { $pull: { slotIds: slotId }, $set: { updatedAt: now } },
    );
    return;
  }
  const left = await parts().updateMany(
    { contractId: id, userId: actor.id, status: "ACTIVE" },
    { $set: { status: "LEFT", updatedAt: now } },
  );
  if (left.modifiedCount === 0)
    throw new ContractError(
      "notYours",
      404,
      "you are not engaged on this contract",
    );
  await freeSlotsOf(id, actor.id);
}
