import "server-only";

import { randomUUID } from "node:crypto";
import { ObjectId } from "bson";
import { readableGameText } from "@/lib/game-text";
import db from "@/lib/db";
import { getItemBySlug } from "@/lib/items";
import { escapeRegex } from "@/lib/inventory";
import { takeFromLot as removeFromLot } from "@/lib/inventory-lots";
import { organizations, type DbOrganization } from "@/lib/orgs";
import { getNpsBodies, PUBLIC_PLACES } from "@/lib/places";
import { systemPositionOf, type Fix } from "@/lib/nps-geometry";
import { displayUnit, fromDisplayQty, toDisplayQty } from "@/lib/units";
import { roundQty } from "@/lib/utils";
import { ACTIVE_MISSION } from "@/lib/data/missions";
import type { PlacePosition } from "@/types/places";
import {
  contractPath,
  contractQuantityLabel,
  DEFAULT_MERIT_PER_UNIT,
  DEFAULT_RELEASE_AFTER_DAYS,
  isContractKind,
  isContractMode,
  isContractUnit,
  isDeliveryHow,
  MAX_CONTRACT_NOTE,
  MAX_CONTRACT_TARGET,
  MAX_CONTRACT_TITLE,
  MAX_DELIVERIES_PER_DAY,
  MAX_DELIVERY_NOTE,
  MAX_MERIT_PER_UNIT,
  MAX_OPEN_CONTRACTS,
  MAX_REFUSAL_REASON,
  MAX_REWARD,
  MAX_SLOTS,
  PATROL_NEAR_KM,
  RECURRENCE_DAYS,
  RELEASE_AFTER_DAYS,
  rewardFor,
  type AppJobBoardSummary,
  type AppOpenContract,
  type ContractActor,
  type ContractDelivery,
  type ContractDetail,
  type ContractErrorCode,
  type ContractKind,
  type ContractMode,
  type ContractNotice,
  type ContractNoticeType,
  type ContractPart,
  type ContractReward,
  type ContractStatus,
  type ContractSupply,
  type ContractUnit,
  type DeliveryHow,
  type DeliveryProof,
  type DeliveryStatus,
  type JobBoardSummary,
  type JobBoardTab,
  type MeritRow,
  type OrgContract,
  type PartStatus,
  type RecurrenceDays,
  type ReviewItem,
} from "@/types/job-board";

/**
 * Le Job Board des organisations (voir `types/job-board.ts`) : les contrats
 * (`orgContracts`), les engagements de chacun (`contractParts`), les
 * livraisons déclarées et leur validation (`contractDeliveries`), et ce qui
 * mérite d'être signalé (`contractNotices`, la cloche du site et les
 * notifications de l'app).
 *
 * Le site, l'app (par l'API) et le serveur MCP passent tous par ici. Réservé
 * aux membres de l'orga ; les éditeurs publient, modifient, closent et
 * valident tout ; le réceptionnaire d'un contrat valide ses livraisons.
 *
 * Rien ne tourne en tâche de fond : le renouvellement des contrats récurrents
 * et la libération des promesses sans livraison se font à la lecture.
 */

// ─── Modèle ──────────────────────────────────────────────────────────────────

type DbSlot = {
  id: string;
  start: Date;
  end: Date;
  takenBy?: { id: ObjectId; name: string };
};

export type DbContract = {
  _id: ObjectId;
  id: string;
  orgId: string;
  kind: ContractKind;
  mode: ContractMode;
  title: string;
  note?: string;
  itemSlug?: string;
  name?: string;
  /** Le nom sans casse, pour rapprocher les lots de l'inventaire. */
  nameKey?: string;
  unit?: ContractUnit;
  minQuality?: number;
  mission?: { id: string; title: string; gameIds: string[] };
  place?: { slug: string; name: string };
  slots?: DbSlot[];
  target: number;
  perPlayerCap?: number;
  maxParticipants?: number;
  releaseAfterDays: number;
  receiver: { id: ObjectId; name: string };
  reward: ContractReward;
  meritPerUnit: number;
  recurrence?: { periodDays: RecurrenceDays; nextAt: Date; carryOver: boolean };
  /** Le cycle en cours : un contrat récurrent repart de zéro à chaque cycle. */
  cycle: number;
  dueAt?: Date;
  priority: boolean;
  /** TAKEN et EXPIRED ne s'écrivent pas : ils se déduisent. */
  status: "OPEN" | "FILLED" | "CLOSED";
  createdBy: { id: ObjectId; name: string };
  createdAt: Date;
  updatedAt: Date;
};

type DbPart = {
  _id: ObjectId;
  contractId: string;
  orgId: string;
  cycle: number;
  userId: ObjectId;
  userName: string;
  promised: number;
  slotIds: string[];
  /** Posé sur les engagements d'un contrat individuel : un seul en cours. */
  solo?: true;
  status: PartStatus;
  lastActivityAt: Date;
  /** Quand la promesse se libère sans livraison ; absent : jamais. */
  releaseAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

type DbDelivery = {
  _id: ObjectId;
  id: string;
  contractId: string;
  orgId: string;
  cycle: number;
  userId: ObjectId;
  userName: string;
  quantity: number;
  quality?: number;
  how: DeliveryHow;
  note?: string;
  inventoryItemId?: string;
  lotName?: string;
  slotId?: string;
  proof?: {
    gameLog?: { missionTitle: string; runId?: string; at: Date };
    patrol?: { start: Date; end: Date; fixes: number; nearKm?: number; nearFixes?: number };
  };
  /** L'identifiant de la mission en jeu : une mission partagée compte une seule fois. */
  runId?: string;
  nearDelivery?: { id: string; userName: string };
  status: DeliveryStatus;
  validatedQuantity?: number;
  reason?: string;
  merit?: number;
  reward?: number;
  reviewer?: { id: ObjectId; name: string };
  reviewedAt?: Date;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};

type DbNotice = {
  _id: ObjectId;
  userId: ObjectId;
  type: ContractNoticeType;
  orgId: string;
  orgName?: string;
  contractId: string;
  deliveryId?: string;
  actorName: string;
  summary: string;
  quantity?: number;
  merit?: number;
  reason?: string;
  at: Date;
  seenAt?: Date;
};

const contracts = () => db.db().collection<DbContract>("orgContracts");
const parts = () => db.db().collection<DbPart>("contractParts");
const deliveries = () => db.db().collection<DbDelivery>("contractDeliveries");
const notices = () => db.db().collection<DbNotice>("contractNotices");
const users = () =>
  db.db().collection<{
    _id: ObjectId;
    name?: string;
    avatar?: string;
    jobAlertsOff?: boolean;
  }>("users");

export class ContractError extends Error {
  constructor(
    readonly code: ContractErrorCode,
    readonly status: number,
    /** Ce qui ne va pas, en anglais, pour l'assistant et les journaux. */
    readonly detail?: string,
  ) {
    super(detail ?? code);
  }
}

/** Le joueur qui agit : son id et le nom affiché. */
export type Actor = { id: ObjectId; name: string };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Deux déclarations d'une même mission à moins de ce délai : sans doute la même partie. */
const NEAR_DELIVERY_MS = 15 * 60 * 1000;
/** Un contrat terminé reste listé parmi « Terminés » ce temps-là. */
const DONE_KEPT_DAYS = 60;
const MAX_NOTIFIED = 1000;
const MAX_FIXES = 2000;
const MAX_SLOT_HOURS = 24;
const BOARD_LIMIT = 100;
/** Une passe de maintenance par orga et par instance, au plus toutes les 20 s. */
const MAINTAIN_EVERY_MS = 20_000;

// ─── Accès ───────────────────────────────────────────────────────────────────

type OrgAccess = {
  org: Pick<DbOrganization, "_id" | "name" | "members">;
  isEditor: boolean;
};

async function orgAccess(orgId: string, userId: ObjectId): Promise<OrgAccess> {
  const org = await organizations().findOne(
    { _id: orgId },
    { projection: { name: 1, members: 1 } },
  );
  const member = org?.members.find((one) => one.userId.equals(userId));
  if (!org || !member) {
    throw new ContractError("notMember", 403, "the job board is for members of the organization");
  }
  return { org, isEditor: member.editor === true };
}

/** Pour les pages : `null` si le joueur n'est pas membre. */
export async function jobBoardAccess(
  orgId: string,
  userId: ObjectId,
): Promise<{ orgName: string; isEditor: boolean } | null> {
  try {
    const access = await orgAccess(orgId, userId);
    return { orgName: access.org.name, isEditor: access.isEditor };
  } catch (error) {
    if (error instanceof ContractError) return null;
    throw error;
  }
}

export async function myOrgIds(userId: ObjectId): Promise<{ id: string; name: string; editor: boolean }[]> {
  const docs = await organizations()
    .find({ "members.userId": userId }, { projection: { name: 1, members: { $elemMatch: { userId } } } })
    .toArray();
  return docs.map((org) => ({
    id: org._id,
    name: org.name,
    editor: org.members?.[0]?.editor === true,
  }));
}

function canReview(doc: DbContract, userId: ObjectId, isEditor: boolean): boolean {
  return isEditor || doc.receiver.id.equals(userId);
}

async function contractFor(id: string, userId: ObjectId) {
  const doc = await contracts().findOne({ id });
  if (!doc) throw new ContractError("notFound", 404, "no such contract");
  const access = await orgAccess(doc.orgId, userId);
  return { doc, ...access };
}

// ─── Entretien : récurrence et promesses libérées ────────────────────────────

const lastMaintained = new Map<string, number>();

/**
 * Renouvelle les contrats récurrents dont le cycle est fini et libère les
 * promesses restées sans livraison. Appelé à la lecture ; une écriture
 * conditionnelle par contrat, pour que deux lectures simultanées ne
 * renouvellent pas deux fois.
 */
async function maintain(orgId: string) {
  const now = Date.now();
  if ((lastMaintained.get(orgId) ?? 0) > now - MAINTAIN_EVERY_MS) return;
  lastMaintained.set(orgId, now);
  await Promise.all([renewDue(orgId, new Date(now)), releaseIdle(orgId, new Date(now))]);
}

async function renewDue(orgId: string, now: Date) {
  const due = await contracts()
    .find({ orgId, status: { $ne: "CLOSED" }, "recurrence.nextAt": { $lte: now } })
    .limit(50)
    .toArray();
  for (const doc of due) {
    const recurrence = doc.recurrence!;
    const period = recurrence.periodDays * DAY_MS;
    const behind = Math.floor((now.getTime() - recurrence.nextAt.getTime()) / period) + 1;
    const shift = behind * period;
    const cycle = doc.cycle + 1;
    const slots = doc.slots?.map((slot) => ({
      id: slot.id,
      start: new Date(slot.start.getTime() + shift),
      end: new Date(slot.end.getTime() + shift),
      ...(recurrence.carryOver && slot.takenBy ? { takenBy: slot.takenBy } : {}),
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

async function freeSlotsOf(contractId: string, userId: ObjectId) {
  await contracts().updateOne(
    { id: contractId, "slots.takenBy.id": userId },
    { $unset: { "slots.$[slot].takenBy": "" } },
    { arrayFilters: [{ "slot.takenBy.id": userId }] },
  );
}

// ─── Lecture ─────────────────────────────────────────────────────────────────

function statusOf(doc: DbContract, soloTaken: boolean, now = Date.now()): ContractStatus {
  if (doc.status !== "OPEN") return doc.status;
  if (!doc.recurrence && doc.dueAt && doc.dueAt.getTime() <= now) return "EXPIRED";
  if (doc.mode === "solo" && soloTaken) return "TAKEN";
  return "OPEN";
}

type Tally = {
  validated: number;
  pending: number;
  byUser: Map<string, { validated: number; pending: number }>;
};

/** Le validé et l'en-attente de chaque contrat, pour son cycle en cours. */
async function tallies(docs: DbContract[]): Promise<Map<string, Tally>> {
  const result = new Map<string, Tally>();
  if (docs.length === 0) return result;
  const rows = await deliveries()
    .aggregate<{
      _id: { contractId: string; cycle: number; status: DeliveryStatus; userId: ObjectId };
      quantity: number;
    }>([
      {
        $match: {
          contractId: { $in: docs.map((doc) => doc.id) },
          status: { $in: ["PENDING", "VALIDATED"] },
        },
      },
      {
        $group: {
          _id: { contractId: "$contractId", cycle: "$cycle", status: "$status", userId: "$userId" },
          quantity: {
            $sum: {
              $cond: [{ $eq: ["$status", "VALIDATED"] }, "$validatedQuantity", "$quantity"],
            },
          },
        },
      },
    ])
    .toArray();
  const cycleOf = new Map(docs.map((doc) => [doc.id, doc.cycle]));
  for (const row of rows) {
    if (cycleOf.get(row._id.contractId) !== row._id.cycle) continue;
    let tally = result.get(row._id.contractId);
    if (!tally) {
      tally = { validated: 0, pending: 0, byUser: new Map() };
      result.set(row._id.contractId, tally);
    }
    const key = String(row._id.userId);
    const mine = tally.byUser.get(key) ?? { validated: 0, pending: 0 };
    if (row._id.status === "VALIDATED") {
      tally.validated = roundQty(tally.validated + row.quantity);
      mine.validated = roundQty(mine.validated + row.quantity);
    } else {
      tally.pending = roundQty(tally.pending + row.quantity);
      mine.pending = roundQty(mine.pending + row.quantity);
    }
    tally.byUser.set(key, mine);
  }
  return result;
}

async function activeParts(docs: DbContract[]): Promise<Map<string, DbPart[]>> {
  const result = new Map<string, DbPart[]>();
  if (docs.length === 0) return result;
  const cycleOf = new Map(docs.map((doc) => [doc.id, doc.cycle]));
  const found = await parts()
    .find({ contractId: { $in: docs.map((doc) => doc.id) }, status: "ACTIVE" })
    .toArray();
  for (const part of found) {
    if (cycleOf.get(part.contractId) !== part.cycle) continue;
    result.set(part.contractId, [...(result.get(part.contractId) ?? []), part]);
  }
  return result;
}

type Lot = {
  _id: ObjectId;
  name: string;
  quality?: number;
  quantity: number;
  unit?: string;
  locationId: string;
};

/** Ce qu'un lot vaut dans l'unité d'un contrat, ou rien s'il ne s'y compte pas. */
function inContractUnit(lot: Pick<Lot, "quantity" | "unit">, unit: ContractUnit | undefined): number | null {
  const lotShown = displayUnit(lot.unit).unit;
  if (!unit) return lotShown === undefined ? lot.quantity : null;
  if (lotShown !== "SCU") return null;
  const scu = toDisplayQty(lot.quantity, lot.unit);
  return roundQty(unit === "cSCU" ? scu * 100 : scu);
}

async function lotsOf(userId: ObjectId, nameKeys: string[]): Promise<Lot[]> {
  if (nameKeys.length === 0) return [];
  const docs = await db
    .db()
    .collection("inventoryItems")
    .find(
      {
        userId: userId.toHexString(),
        $or: nameKeys.map((key) => ({
          name: { $regex: `^\\s*${escapeRegex(key)}\\s*$`, $options: "i" },
        })),
      },
      { projection: { name: 1, quality: 1, quantity: 1, unit: 1, locationId: 1 } },
    )
    .limit(500)
    .toArray();
  return docs as unknown as Lot[];
}

function lotCounts(lot: Lot, doc: DbContract): number | null {
  if (lot.name.trim().toLowerCase() !== doc.nameKey) return null;
  if (doc.minQuality !== undefined && (lot.quality === undefined || lot.quality < doc.minQuality)) {
    return null;
  }
  const amount = inContractUnit(lot, doc.unit);
  return amount !== null && amount > 0 ? amount : null;
}

async function locationNames(ids: string[]): Promise<Map<string, string>> {
  const valid = [...new Set(ids)].filter((id) => ObjectId.isValid(id));
  if (valid.length === 0) return new Map();
  const docs = await db
    .db()
    .collection("locations")
    .find({ _id: { $in: valid.map((id) => new ObjectId(id)) } }, { projection: { name: 1 } })
    .toArray();
  return new Map(docs.map((doc) => [String(doc._id), doc.name as string]));
}

/** « Vous en avez » : ce que les lots du lecteur couvrent de chaque collecte. */
async function supplies(viewerId: ObjectId, docs: DbContract[]): Promise<Map<string, ContractSupply>> {
  const collects = docs.filter((doc) => doc.kind === "collect" && doc.nameKey);
  const lots = await lotsOf(viewerId, [...new Set(collects.map((doc) => doc.nameKey!))]);
  const result = new Map<string, ContractSupply>();
  if (lots.length === 0) return result;
  const biggestOf = new Map<string, Lot>();
  for (const doc of collects) {
    let quantity = 0;
    let quality: number | undefined;
    let size = 0;
    for (const lot of lots) {
      const amount = lotCounts(lot, doc);
      if (amount === null) continue;
      quantity += amount;
      if (lot.quality !== undefined) quality = Math.max(quality ?? 0, lot.quality);
      if (amount > size) {
        size = amount;
        biggestOf.set(doc.id, lot);
      }
    }
    if (quantity > 0) result.set(doc.id, { quantity: roundQty(quantity), ...(quality !== undefined && { quality }) });
  }
  const names = await locationNames([...biggestOf.values()].map((lot) => lot.locationId));
  for (const [id, lot] of biggestOf) {
    const name = names.get(lot.locationId);
    if (name && result.has(id)) result.get(id)!.locationName = name;
  }
  return result;
}

async function avatarsOf(ids: ObjectId[]): Promise<Map<string, string>> {
  const unique = [...new Map(ids.map((id) => [String(id), id])).values()];
  if (unique.length === 0) return new Map();
  const docs = await users()
    .find({ _id: { $in: unique } }, { projection: { avatar: 1 } })
    .toArray();
  return new Map(docs.flatMap((doc) => (doc.avatar ? [[String(doc._id), doc.avatar]] : [])));
}

function actorOf(person: { id: ObjectId; name: string }, avatars: Map<string, string>): ContractActor {
  const avatar = avatars.get(String(person.id));
  return { id: String(person.id), name: person.name, ...(avatar && { avatar }) };
}

/** Les contrats en clair pour un lecteur : avancement, sa part, ses droits, « Vous en avez ». */
async function describe(
  docs: DbContract[],
  viewerId: ObjectId,
  access: Map<string, { name: string; editor: boolean }>,
  { withSupply = true }: { withSupply?: boolean } = {},
): Promise<OrgContract[]> {
  if (docs.length === 0) return [];
  const [tally, active, avatars, supply] = await Promise.all([
    tallies(docs),
    activeParts(docs),
    avatarsOf(docs.flatMap((doc) => [doc.receiver.id, doc.createdBy.id])),
    withSupply ? supplies(viewerId, docs) : Promise.resolve(new Map<string, ContractSupply>()),
  ]);
  const now = Date.now();
  const viewerKey = String(viewerId);
  return docs.map((doc) => {
    const counts = tally.get(doc.id);
    const validated = counts?.validated ?? 0;
    const pending = counts?.pending ?? 0;
    const engaged = active.get(doc.id) ?? [];
    const promised = roundQty(
      engaged.reduce((sum, part) => {
        const done = counts?.byUser.get(String(part.userId));
        return sum + Math.max(0, part.promised - (done?.validated ?? 0) - (done?.pending ?? 0));
      }, 0),
    );
    const mine = engaged.find((part) => part.userId.equals(viewerId));
    const myCounts = counts?.byUser.get(viewerKey);
    const orgAccessOf = access.get(doc.orgId);
    const isEditor = orgAccessOf?.editor === true;
    return {
      id: doc.id,
      orgId: doc.orgId,
      orgName: orgAccessOf?.name ?? "",
      kind: doc.kind,
      mode: doc.mode,
      title: doc.title,
      ...(doc.note && { note: doc.note }),
      ...(doc.itemSlug && { itemSlug: doc.itemSlug }),
      ...(doc.name && { name: doc.name }),
      ...(doc.unit && { unit: doc.unit }),
      ...(doc.minQuality !== undefined && { minQuality: doc.minQuality }),
      ...(doc.mission && {
        mission: { ...doc.mission, title: readableGameText(doc.mission.title) },
      }),
      ...(doc.place && { place: doc.place }),
      ...(doc.slots && {
        slots: doc.slots.map((slot) => ({
          id: slot.id,
          start: slot.start.toISOString(),
          end: slot.end.toISOString(),
          ...(slot.takenBy && { takenBy: { id: String(slot.takenBy.id), name: slot.takenBy.name } }),
        })),
      }),
      target: doc.target,
      ...(doc.perPlayerCap !== undefined && { perPlayerCap: doc.perPlayerCap }),
      ...(doc.maxParticipants !== undefined && { maxParticipants: doc.maxParticipants }),
      releaseAfterDays: doc.releaseAfterDays,
      receiver: actorOf(doc.receiver, avatars),
      reward: doc.reward,
      meritPerUnit: doc.meritPerUnit,
      ...(doc.recurrence && {
        recurrence: {
          periodDays: doc.recurrence.periodDays,
          nextAt: doc.recurrence.nextAt.toISOString(),
          carryOver: doc.recurrence.carryOver,
        },
      }),
      cycle: doc.cycle,
      ...(doc.recurrence
        ? { dueAt: doc.recurrence.nextAt.toISOString() }
        : doc.dueAt && { dueAt: doc.dueAt.toISOString() }),
      priority: doc.priority,
      status: statusOf(doc, engaged.length > 0, now),
      validated,
      pending,
      promised,
      remaining: Math.max(0, roundQty(doc.target - validated)),
      participants: engaged.length,
      createdBy: actorOf(doc.createdBy, avatars),
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      ...((mine || myCounts) && {
        myPart: {
          engaged: !!mine,
          promised: mine?.promised ?? 0,
          pending: myCounts?.pending ?? 0,
          validated: myCounts?.validated ?? 0,
          slotIds: mine?.slotIds ?? [],
        },
      }),
      canManage: isEditor,
      canReview: canReview(doc, viewerId, isEditor),
      ...(supply.get(doc.id) && { supply: supply.get(doc.id) }),
    } satisfies OrgContract;
  });
}

function toDelivery(doc: DbDelivery, avatars: Map<string, string>): ContractDelivery {
  const proof: DeliveryProof | undefined = doc.proof
    ? {
        ...(doc.proof.gameLog && {
          gameLog: {
            missionTitle: doc.proof.gameLog.missionTitle,
            ...(doc.proof.gameLog.runId && { runId: doc.proof.gameLog.runId }),
            at: doc.proof.gameLog.at.toISOString(),
          },
        }),
        ...(doc.proof.patrol && {
          patrol: {
            ...doc.proof.patrol,
            start: doc.proof.patrol.start.toISOString(),
            end: doc.proof.patrol.end.toISOString(),
          },
        }),
      }
    : undefined;
  return {
    id: doc.id,
    contractId: doc.contractId,
    cycle: doc.cycle,
    user: actorOf({ id: doc.userId, name: doc.userName }, avatars),
    quantity: doc.quantity,
    ...(doc.quality !== undefined && { quality: doc.quality }),
    how: doc.how,
    ...(doc.note && { note: doc.note }),
    ...(doc.inventoryItemId && { inventoryItemId: doc.inventoryItemId }),
    ...(doc.lotName && { lotName: doc.lotName }),
    ...(doc.slotId && { slotId: doc.slotId }),
    ...(proof && { proof }),
    ...(doc.nearDelivery && { nearDelivery: doc.nearDelivery }),
    status: doc.status,
    ...(doc.validatedQuantity !== undefined && { validatedQuantity: doc.validatedQuantity }),
    ...(doc.reason && { reason: doc.reason }),
    ...(doc.merit !== undefined && { merit: doc.merit }),
    ...(doc.reward !== undefined && { reward: doc.reward }),
    ...(doc.reviewer && { reviewedBy: { id: String(doc.reviewer.id), name: doc.reviewer.name } }),
    ...(doc.reviewedAt && { reviewedAt: doc.reviewedAt.toISOString() }),
    ...(doc.paidAt && { paidAt: doc.paidAt.toISOString() }),
    createdAt: doc.createdAt.toISOString(),
  };
}

async function membersOf(org: OrgAccess["org"]): Promise<ContractActor[]> {
  const docs = await users()
    .find(
      { _id: { $in: org.members.map((member) => member.userId) } },
      { projection: { name: 1, avatar: 1 } },
    )
    .toArray();
  return docs
    .map((user) => ({
      id: String(user._id),
      name: user.name || "?",
      ...(user.avatar && { avatar: user.avatar }),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type BoardFilters = {
  tab?: JobBoardTab;
  kind?: ContractKind;
  q?: string;
};

function sortBoard(list: OrgContract[]): OrgContract[] {
  return list.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority ? -1 : 1;
    const due = (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999");
    if (due !== 0) return due;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/** Le Job Board d'une orga, onglet par onglet. */
export async function listJobBoard(
  actor: Actor,
  orgId: string,
  filters: BoardFilters = {},
): Promise<JobBoardSummary> {
  const access = await orgAccess(orgId, actor.id);
  await maintain(orgId);
  const tab = filters.tab ?? "board";
  const query: Record<string, unknown> = { orgId };
  if (filters.kind) query.kind = filters.kind;
  if (filters.q?.trim()) {
    const words = escapeRegex(filters.q.trim());
    query.$or = [
      { title: { $regex: words, $options: "i" } },
      { name: { $regex: words, $options: "i" } },
      { "mission.title": { $regex: words, $options: "i" } },
      { "place.name": { $regex: words, $options: "i" } },
    ];
  }
  const now = new Date();
  if (tab === "board") {
    query.status = "OPEN";
    query.$and = [
      { $or: [{ dueAt: { $exists: false } }, { dueAt: { $gt: now } }, { recurrence: { $exists: true } }] },
    ];
  } else if (tab === "done") {
    query.updatedAt = { $gt: new Date(now.getTime() - DONE_KEPT_DAYS * DAY_MS) };
    query.$and = [
      {
        $or: [
          { status: { $in: ["FILLED", "CLOSED"] } },
          { status: "OPEN", recurrence: { $exists: false }, dueAt: { $lte: now } },
        ],
      },
    ];
  } else if (tab === "mine") {
    const [myParts, myPending] = await Promise.all([
      parts().distinct("contractId", { orgId, userId: actor.id, status: "ACTIVE" }),
      deliveries().distinct("contractId", { orgId, userId: actor.id, status: "PENDING" }),
    ]);
    query.id = { $in: [...new Set([...myParts, ...myPending])] };
  } else if (tab === "review") {
    const waiting = await deliveries().distinct("contractId", { orgId, status: "PENDING" });
    query.id = { $in: waiting };
    if (!access.isEditor) query["receiver.id"] = actor.id;
  }
  const docs = await contracts()
    .find(query)
    .sort({ updatedAt: -1 })
    .limit(BOARD_LIMIT)
    .toArray();
  const accessMap = new Map([[orgId, { name: access.org.name, editor: access.isEditor }]]);
  const [described, members, toReview] = await Promise.all([
    describe(docs, actor.id, accessMap),
    membersOf(access.org),
    countToReview(actor.id, orgId, access.isEditor),
  ]);
  return {
    org: { id: orgId, name: access.org.name },
    isEditor: access.isEditor,
    members,
    contracts: tab === "done" ? described : sortBoard(described),
    toReview,
  };
}

async function countToReview(userId: ObjectId, orgId: string, isEditor: boolean): Promise<number> {
  if (isEditor) return deliveries().countDocuments({ orgId, status: "PENDING" });
  const mineToReview = await contracts().distinct("id", { orgId, "receiver.id": userId });
  if (mineToReview.length === 0) return 0;
  return deliveries().countDocuments({
    contractId: { $in: mineToReview },
    status: "PENDING",
    userId: { $ne: userId },
  });
}

/** La file « À valider » : les livraisons en attente que le lecteur peut trancher. */
export async function listReviewQueue(actor: Actor, orgId: string): Promise<ReviewItem[]> {
  const access = await orgAccess(orgId, actor.id);
  const reviewable = access.isEditor
    ? undefined
    : await contracts().distinct("id", { orgId, "receiver.id": actor.id });
  const pending = await deliveries()
    .find({ orgId, status: "PENDING", ...(reviewable && { contractId: { $in: reviewable } }) })
    .sort({ createdAt: 1 })
    .limit(200)
    .toArray();
  const docs = await contracts()
    .find({ id: { $in: [...new Set(pending.map((one) => one.contractId))] } })
    .toArray();
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const accessMap = new Map([[orgId, { name: access.org.name, editor: access.isEditor }]]);
  const described = new Map(
    (await describe(docs, actor.id, accessMap, { withSupply: false })).map((one) => [one.id, one]),
  );
  const avatars = await avatarsOf(pending.map((one) => one.userId));
  return pending.flatMap((one) => {
    const doc = byId.get(one.contractId);
    const contract = described.get(one.contractId);
    if (!doc || !contract || !canReview(doc, actor.id, access.isEditor)) return [];
    if (!access.isEditor && one.userId.equals(actor.id)) return [];
    return [
      {
        delivery: toDelivery(one, avatars),
        contract: {
          id: contract.id,
          title: contract.title,
          kind: contract.kind,
          ...(contract.unit && { unit: contract.unit }),
          target: contract.target,
          validated: contract.validated,
          reward: contract.reward,
          meritPerUnit: contract.meritPerUnit,
        },
      },
    ];
  });
}

/** Une fiche : le contrat, les engagements, les livraisons du cycle et mes lots qui comptent. */
export async function getContractDetail(actor: Actor, id: string): Promise<ContractDetail> {
  const first = await contractFor(id, actor.id);
  await maintain(first.doc.orgId);
  const doc = (await contracts().findOne({ id })) ?? first.doc;
  const accessMap = new Map([[doc.orgId, { name: first.org.name, editor: first.isEditor }]]);
  const [[contract], engaged, delivered] = await Promise.all([
    describe([doc], actor.id, accessMap, { withSupply: false }),
    parts()
      .find({ contractId: id, cycle: doc.cycle, status: "ACTIVE" })
      .sort({ createdAt: 1 })
      .toArray(),
    deliveries()
      .find({ contractId: id, $or: [{ cycle: doc.cycle }, { status: "PENDING" }] })
      .sort({ createdAt: -1 })
      .limit(300)
      .toArray(),
  ]);
  const avatars = await avatarsOf([
    ...engaged.map((part) => part.userId),
    ...delivered.map((one) => one.userId),
  ]);
  const byUser = new Map<string, { validated: number; pending: number }>();
  for (const one of delivered) {
    if (one.cycle !== doc.cycle) continue;
    const key = String(one.userId);
    const entry = byUser.get(key) ?? { validated: 0, pending: 0 };
    if (one.status === "VALIDATED") entry.validated = roundQty(entry.validated + (one.validatedQuantity ?? 0));
    if (one.status === "PENDING") entry.pending = roundQty(entry.pending + one.quantity);
    byUser.set(key, entry);
  }
  const partList: ContractPart[] = engaged.map((part) => ({
    id: String(part._id),
    user: actorOf({ id: part.userId, name: part.userName }, avatars),
    promised: part.promised,
    validated: byUser.get(String(part.userId))?.validated ?? 0,
    pending: byUser.get(String(part.userId))?.pending ?? 0,
    slotIds: part.slotIds,
    status: part.status,
    createdAt: part.createdAt.toISOString(),
    lastActivityAt: part.lastActivityAt.toISOString(),
  }));
  let lots: ContractDetail["lots"] = [];
  if (doc.kind === "collect" && doc.nameKey) {
    const mine = (await lotsOf(actor.id, [doc.nameKey]))
      .map((lot) => ({ lot, amount: lotCounts(lot, doc) }))
      .filter((entry): entry is { lot: Lot; amount: number } => entry.amount !== null);
    const names = await locationNames(mine.map((entry) => entry.lot.locationId));
    lots = mine.map(({ lot, amount }) => ({
      id: String(lot._id),
      name: lot.name,
      quantity: amount,
      ...(lot.quality !== undefined && { quality: lot.quality }),
      ...(names.get(lot.locationId) && { locationName: names.get(lot.locationId) }),
    }));
  }
  return {
    contract,
    parts: partList,
    deliveries: delivered.map((one) => toDelivery(one, avatars)),
    lots,
  };
}

/** Le classement du mois : mérite, livraisons validées et paie de chacun. */
export async function meritRanking(
  actor: Actor,
  orgId: string,
  month?: string,
): Promise<{ month: string; rows: MeritRow[] }> {
  await orgAccess(orgId, actor.id);
  const now = new Date();
  const match = /^(\d{4})-(\d{2})$/.exec(month ?? "");
  const year = match ? Number(match[1]) : now.getUTCFullYear();
  const monthIndex = match ? Number(match[2]) - 1 : now.getUTCMonth();
  if (monthIndex < 0 || monthIndex > 11) invalid("month must be YYYY-MM");
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1));
  const rows = await deliveries()
    .aggregate<{
      _id: ObjectId;
      name: string;
      merit: number;
      deliveries: number;
      reward: number;
      unpaid: number;
    }>([
      { $match: { orgId, status: "VALIDATED", reviewedAt: { $gte: start, $lt: end } } },
      {
        $group: {
          _id: "$userId",
          name: { $last: "$userName" },
          merit: { $sum: { $ifNull: ["$merit", 0] } },
          deliveries: { $sum: 1 },
          reward: { $sum: { $ifNull: ["$reward", 0] } },
          unpaid: {
            $sum: {
              $cond: [{ $ifNull: ["$paidAt", false] }, 0, { $ifNull: ["$reward", 0] }],
            },
          },
        },
      },
      { $sort: { merit: -1, deliveries: -1 } },
      { $limit: 200 },
    ])
    .toArray();
  const avatars = await avatarsOf(rows.map((row) => row._id));
  return {
    month: `${year}-${String(monthIndex + 1).padStart(2, "0")}`,
    rows: rows.map((row) => ({
      user: actorOf({ id: row._id, name: row.name }, avatars),
      merit: roundQty(row.merit),
      deliveries: row.deliveries,
      reward: row.reward,
      unpaid: row.unpaid,
    })),
  };
}

// ─── Saisie ──────────────────────────────────────────────────────────────────

function invalid(detail: string): never {
  throw new ContractError("invalid", 400, detail);
}

function optionalNumber(
  value: unknown,
  field: string,
  { min, max, integer }: { min: number; max: number; integer?: boolean },
): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) invalid(`${field} must be a number`);
  if (integer && !Number.isInteger(number)) invalid(`${field} must be a whole number`);
  if (number < min || number > max) invalid(`${field} must be between ${min} and ${max}`);
  return number;
}

function optionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") invalid(`${field} must be text`);
  const text = value.trim();
  if (text.length > max) invalid(`${field} is longer than ${max} characters`);
  return text || undefined;
}

function optionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" && typeof value !== "number") invalid(`${field} must be a date`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) invalid(`${field} must be a date`);
  return date;
}

/** Ce qu'on saisit pour publier ou modifier un contrat (site, app, MCP). */
export type ContractInput = {
  kind?: string;
  mode?: string;
  title?: string;
  note?: string | null;
  itemSlug?: string | null;
  name?: string | null;
  unit?: string | null;
  minQuality?: number | string | null;
  missionId?: string | null;
  placeSlug?: string | null;
  slots?: { id?: string; start: string; end: string }[] | null;
  target?: number | string;
  perPlayerCap?: number | string | null;
  maxParticipants?: number | string | null;
  releaseAfterDays?: number | string;
  receiverId?: string | null;
  reward?: { kind?: string; amount?: number | string; text?: string } | null;
  meritPerUnit?: number | string | null;
  recurrence?: { periodDays?: number | string; carryOver?: boolean } | null;
  dueAt?: string | null;
  priority?: boolean;
};

async function catalogItem(
  slug: unknown,
  name: string | undefined,
): Promise<{ slug: string; name: string; kind: string } | null> {
  if (typeof slug === "string" && slug) {
    const item = await getItemBySlug(slug);
    if (!item) invalid("unknown catalogue item");
    return { slug: item.slug, name: item.name, kind: item.kind };
  }
  if (!name) return null;
  const doc = await db
    .db()
    .collection("gameItems")
    .findOne(
      { name: { $regex: `^${escapeRegex(name)}$`, $options: "i" } },
      { projection: { slug: 1, name: 1, kind: 1 } },
    );
  return doc ? { slug: doc.slug as string, name: doc.name as string, kind: doc.kind as string } : null;
}

async function missionOf(missionId: unknown): Promise<DbContract["mission"]> {
  if (typeof missionId !== "string" || !ObjectId.isValid(missionId)) invalid("missionId is required");
  const doc = await db
    .db()
    .collection("missions")
    .findOne(
      { _id: new ObjectId(missionId), ...ACTIVE_MISSION },
      { projection: { title: 1, gameIds: 1, id: 1 } },
    );
  if (!doc) invalid("unknown mission: find it with search_missions");
  const gameIds = [
    ...new Set([...(((doc.gameIds as string[] | undefined) ?? [])), ...(doc.id ? [doc.id as string] : [])]),
  ];
  return { id: String(doc._id), title: doc.title as string, gameIds };
}

async function placeOf(placeSlug: unknown, orgId: string) {
  if (typeof placeSlug !== "string" || !placeSlug) return undefined;
  const doc = await db
    .db()
    .collection("gameLocations")
    .findOne(
      { slug: placeSlug, $or: [PUBLIC_PLACES, { "privacy.orgId": orgId }] },
      { projection: { slug: 1, name: 1 } },
    );
  if (!doc) invalid("unknown place");
  return { slug: doc.slug as string, name: doc.name as string };
}

function slotsOf(raw: ContractInput["slots"], previous?: DbSlot[]): DbSlot[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) invalid("slots must be a list");
  if (raw.length > MAX_SLOTS) invalid(`at most ${MAX_SLOTS} slots`);
  const slots = raw.map((slot, index) => {
    const start = optionalDate(slot?.start, `slots[${index}].start`);
    const end = optionalDate(slot?.end, `slots[${index}].end`);
    if (!start || !end) invalid(`slots[${index}] needs a start and an end`);
    if (end <= start) invalid(`slots[${index}] ends before it starts`);
    if (end.getTime() - start.getTime() > MAX_SLOT_HOURS * 3600_000) {
      invalid(`a slot lasts at most ${MAX_SLOT_HOURS} hours`);
    }
    const kept = slot.id ? previous?.find((one) => one.id === slot.id) : undefined;
    return {
      id: kept?.id ?? randomUUID(),
      start,
      end,
      ...(kept?.takenBy && { takenBy: kept.takenBy }),
    };
  });
  return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
}

function rewardOf(raw: ContractInput["reward"]): ContractReward {
  if (!raw || !raw.kind || raw.kind === "none") return { kind: "none" };
  if (raw.kind === "perUnit" || raw.kind === "pool") {
    const amount = optionalNumber(raw.amount, "reward.amount", { min: 1, max: MAX_REWARD, integer: true });
    if (amount === undefined) invalid("reward.amount is required");
    return { kind: raw.kind, amount };
  }
  if (raw.kind === "text") {
    const text = optionalText(raw.text, "reward.text", 200);
    if (!text) invalid("reward.text is required");
    return { kind: "text", text };
  }
  invalid("reward.kind must be none, perUnit, pool or text");
}

async function receiverOf(
  raw: unknown,
  access: OrgAccess,
  fallback: Actor,
): Promise<{ id: ObjectId; name: string }> {
  if (raw === undefined || raw === null || raw === "") return { id: fallback.id, name: fallback.name };
  if (typeof raw !== "string" || !ObjectId.isValid(raw)) invalid("unknown receiver");
  const id = new ObjectId(raw);
  if (!access.org.members.some((member) => member.userId.equals(id))) {
    invalid("the receiver must be a member of the organization");
  }
  const user = await users().findOne({ _id: id }, { projection: { name: 1 } });
  return { id, name: user?.name || "?" };
}

function recurrenceOf(
  raw: ContractInput["recurrence"],
  dueAt: Date | undefined,
  now: Date,
): DbContract["recurrence"] {
  if (!raw) return undefined;
  const periodDays = Number(raw.periodDays);
  if (!(RECURRENCE_DAYS as readonly number[]).includes(periodDays)) {
    invalid(`recurrence.periodDays must be one of ${RECURRENCE_DAYS.join(", ")}`);
  }
  const nextAt = dueAt && dueAt > now ? dueAt : new Date(now.getTime() + periodDays * DAY_MS);
  return { periodDays: periodDays as RecurrenceDays, nextAt, carryOver: raw.carryOver === true };
}

async function checkOpenLimit(orgId: string) {
  // Un contrat ponctuel échu reste « OPEN » en base (EXPIRED est calculé) : il ne compte plus.
  const open = await contracts().countDocuments({
    orgId,
    status: "OPEN",
    $or: [{ dueAt: { $exists: false } }, { dueAt: { $gt: new Date() } }, { recurrence: { $exists: true } }],
  });
  if (open >= MAX_OPEN_CONTRACTS) {
    throw new ContractError("tooMany", 429, `at most ${MAX_OPEN_CONTRACTS} open contracts per organization`);
  }
}

/** Publie un contrat ; réservé aux éditeurs. */
export async function createContract(
  actor: Actor,
  orgId: string,
  input: ContractInput,
): Promise<OrgContract> {
  const access = await orgAccess(orgId, actor.id);
  if (!access.isEditor) throw new ContractError("notEditor", 403, "only editors publish contracts");
  const kind = input.kind;
  if (!isContractKind(kind)) invalid("kind must be collect, mission, patrol or task");
  const mode = input.mode ?? "team";
  if (!isContractMode(mode)) invalid("mode must be solo or team");
  const title = optionalText(input.title, "title", MAX_CONTRACT_TITLE);
  if (!title) invalid("title is required");
  const note = optionalText(input.note, "note", MAX_CONTRACT_NOTE);
  const now = new Date();

  let item: Awaited<ReturnType<typeof catalogItem>> = null;
  let name: string | undefined;
  let unit: ContractUnit | undefined;
  let minQuality: number | undefined;
  let mission: DbContract["mission"];
  let place: DbContract["place"];
  let slots: DbSlot[] | undefined;
  if (kind === "collect") {
    const typed = optionalText(input.name, "name", MAX_CONTRACT_TITLE);
    item = await catalogItem(input.itemSlug, typed);
    name = item?.name ?? typed;
    if (!name) invalid("a collect contract needs a name or a catalogue item");
    if (input.unit !== undefined && input.unit !== null && input.unit !== "") {
      if (!isContractUnit(input.unit)) invalid("unit must be SCU, cSCU or none");
      unit = input.unit;
    } else if (item?.kind === "resource" && input.unit !== null && input.unit !== "") {
      unit = "SCU";
    }
    minQuality = optionalNumber(input.minQuality, "minQuality", { min: 0, max: 1000, integer: true });
  } else if (kind === "mission") {
    mission = await missionOf(input.missionId);
  } else if (kind === "patrol") {
    place = await placeOf(input.placeSlug, orgId);
    slots = slotsOf(input.slots);
  }
  let target = optionalNumber(input.target, "target", { min: 0.01, max: MAX_CONTRACT_TARGET });
  if (kind === "patrol" && slots && slots.length > 0) target = slots.length;
  target ??= kind === "collect" ? undefined : 1;
  if (target === undefined) invalid("target is required");
  if ((kind !== "collect" || !unit) && !Number.isInteger(target)) invalid("target must be a whole number");

  const dueAt = optionalDate(input.dueAt, "dueAt");
  if (dueAt && dueAt <= now && !input.recurrence) invalid("dueAt is in the past");
  const releaseAfterDays = Number(input.releaseAfterDays ?? DEFAULT_RELEASE_AFTER_DAYS);
  if (!(RELEASE_AFTER_DAYS as readonly number[]).includes(releaseAfterDays)) {
    invalid(`releaseAfterDays must be one of ${RELEASE_AFTER_DAYS.join(", ")}`);
  }
  const perPlayerCap = mode === "team"
    ? optionalNumber(input.perPlayerCap, "perPlayerCap", { min: 0.01, max: MAX_CONTRACT_TARGET })
    : undefined;
  const maxParticipants = mode === "team"
    ? optionalNumber(input.maxParticipants, "maxParticipants", { min: 1, max: 500, integer: true })
    : undefined;
  const meritPerUnit =
    optionalNumber(input.meritPerUnit, "meritPerUnit", { min: 0, max: MAX_MERIT_PER_UNIT }) ??
    DEFAULT_MERIT_PER_UNIT[kind];
  const recurrence = recurrenceOf(input.recurrence, dueAt, now);
  const receiver = await receiverOf(input.receiverId, access, actor);
  await checkOpenLimit(orgId);

  const doc: DbContract = {
    _id: new ObjectId(),
    id: randomUUID(),
    orgId,
    kind,
    mode,
    title,
    ...(note && { note }),
    ...(item && { itemSlug: item.slug }),
    ...(name && { name, nameKey: name.trim().toLowerCase() }),
    ...(unit && { unit }),
    ...(minQuality !== undefined && { minQuality }),
    ...(mission && { mission }),
    ...(place && { place }),
    ...(slots && { slots }),
    target: roundQty(target),
    ...(perPlayerCap !== undefined && { perPlayerCap }),
    ...(maxParticipants !== undefined && { maxParticipants }),
    releaseAfterDays,
    receiver,
    reward: rewardOf(input.reward),
    meritPerUnit,
    ...(recurrence && { recurrence }),
    cycle: 1,
    ...(!recurrence && dueAt && { dueAt }),
    priority: input.priority === true,
    status: "OPEN",
    createdBy: { id: actor.id, name: actor.name },
    createdAt: now,
    updatedAt: now,
  };
  await contracts().insertOne(doc);
  await announce(doc, access.org);
  const [described] = await describe(
    [doc],
    actor.id,
    new Map([[orgId, { name: access.org.name, editor: true }]]),
    { withSupply: false },
  );
  return described;
}

export type ContractChange = ContractInput & { action?: "close" | "reopen" };

/** Modifie, clôt ou rouvre un contrat ; réservé aux éditeurs. Le genre et l'objet ne changent pas. */
export async function changeContract(
  actor: Actor,
  id: string,
  input: ContractChange,
): Promise<OrgContract> {
  const { doc, org, isEditor } = await contractFor(id, actor.id);
  if (!isEditor) throw new ContractError("notEditor", 403, "only editors change contracts");
  const now = new Date();
  const set: Partial<DbContract> & Record<string, unknown> = { updatedAt: now };
  const unset: Record<string, ""> = {};

  if (input.action === "close") {
    set.status = "CLOSED";
  } else if (input.action === "reopen") {
    if (doc.status === "OPEN") invalid("the contract is already open");
    if (doc.status === "FILLED" && input.target === undefined) {
      // Rouvrir un contrat rempli sans relever l'objectif le remplirait aussitôt.
      invalid("raise the target to reopen a filled contract");
    }
    await checkOpenLimit(doc.orgId);
    set.status = "OPEN";
  }
  if (input.title !== undefined) {
    const title = optionalText(input.title, "title", MAX_CONTRACT_TITLE);
    if (!title) invalid("title cannot be empty");
    set.title = title;
  }
  if (input.note !== undefined) {
    const note = optionalText(input.note, "note", MAX_CONTRACT_NOTE);
    if (note) set.note = note;
    else unset.note = "";
  }
  if (doc.kind === "collect" && input.minQuality !== undefined) {
    const minQuality = optionalNumber(input.minQuality, "minQuality", { min: 0, max: 1000, integer: true });
    if (minQuality === undefined) unset.minQuality = "";
    else set.minQuality = minQuality;
  }
  if (doc.kind === "patrol" && input.placeSlug !== undefined) {
    const place = await placeOf(input.placeSlug, doc.orgId);
    if (place) set.place = place;
    else unset.place = "";
  }
  let target = doc.target;
  if (doc.kind === "patrol" && input.slots !== undefined) {
    const slots = slotsOf(input.slots, doc.slots);
    if (slots && slots.length > 0) {
      set.slots = slots;
      target = slots.length;
    } else unset.slots = "";
  }
  // La liste de créneaux telle qu'elle sera après la modification.
  const nextSlots = set.slots ?? (unset.slots !== undefined ? [] : doc.slots);
  if (input.target !== undefined && !(doc.kind === "patrol" && nextSlots?.length)) {
    const value = optionalNumber(input.target, "target", { min: 0.01, max: MAX_CONTRACT_TARGET });
    if (value === undefined) invalid("target cannot be empty");
    if ((doc.kind !== "collect" || !doc.unit) && !Number.isInteger(value)) invalid("target must be a whole number");
    target = roundQty(value);
  }
  set.target = target;
  if (doc.mode === "team" && input.perPlayerCap !== undefined) {
    const cap = optionalNumber(input.perPlayerCap, "perPlayerCap", { min: 0.01, max: MAX_CONTRACT_TARGET });
    if (cap === undefined) unset.perPlayerCap = "";
    else set.perPlayerCap = cap;
  }
  if (doc.mode === "team" && input.maxParticipants !== undefined) {
    const max = optionalNumber(input.maxParticipants, "maxParticipants", { min: 1, max: 500, integer: true });
    if (max === undefined) unset.maxParticipants = "";
    else set.maxParticipants = max;
  }
  if (input.releaseAfterDays !== undefined) {
    const days = Number(input.releaseAfterDays);
    if (!(RELEASE_AFTER_DAYS as readonly number[]).includes(days)) {
      invalid(`releaseAfterDays must be one of ${RELEASE_AFTER_DAYS.join(", ")}`);
    }
    set.releaseAfterDays = days;
  }
  if (input.receiverId !== undefined && input.receiverId !== null) {
    set.receiver = await receiverOf(input.receiverId, { org, isEditor }, actor);
  }
  if (input.reward !== undefined) set.reward = rewardOf(input.reward);
  if (input.meritPerUnit !== undefined && input.meritPerUnit !== null) {
    set.meritPerUnit = optionalNumber(input.meritPerUnit, "meritPerUnit", { min: 0, max: MAX_MERIT_PER_UNIT })!;
  }
  if (input.priority !== undefined) set.priority = input.priority === true;
  const dueAt = input.dueAt !== undefined ? optionalDate(input.dueAt, "dueAt") : undefined;
  if (input.recurrence !== undefined) {
    if (input.recurrence === null) unset.recurrence = "";
    else {
      const period = Number(input.recurrence.periodDays);
      const sameNext =
        doc.recurrence && doc.recurrence.periodDays === period && !dueAt ? doc.recurrence.nextAt : undefined;
      const recurrence = recurrenceOf(input.recurrence, dueAt ?? sameNext, now)!;
      set.recurrence = recurrence;
      unset.dueAt = "";
    }
  }
  if (input.dueAt !== undefined && !set.recurrence && !(doc.recurrence && input.recurrence === undefined)) {
    if (dueAt && dueAt <= now) invalid("dueAt is in the past");
    if (dueAt) set.dueAt = dueAt;
    else unset.dueAt = "";
  }

  // Un objectif relevé rouvre un contrat rempli ; abaissé, il peut le remplir.
  const nextStatus = (set.status as DbContract["status"] | undefined) ?? doc.status;
  if (nextStatus !== "CLOSED" && input.action !== "close") {
    const tally = (await tallies([doc])).get(doc.id);
    const validated = tally?.validated ?? 0;
    if (nextStatus === "FILLED" && validated < target) set.status = "OPEN";
    if (nextStatus === "OPEN" && validated >= target) set.status = "FILLED";
  }

  const updated = await contracts().findOneAndUpdate(
    { _id: doc._id },
    { $set: set, ...(Object.keys(unset).length > 0 && { $unset: unset }) },
    { returnDocument: "after" },
  );
  if (!updated) throw new ContractError("notFound", 404, "no such contract");
  const [described] = await describe(
    [updated],
    actor.id,
    new Map([[doc.orgId, { name: org.name, editor: true }]]),
    { withSupply: false },
  );
  return described;
}

// ─── Engagements ─────────────────────────────────────────────────────────────

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

function checkTakeable(doc: DbContract) {
  if (doc.status !== "OPEN") throw new ContractError("closed", 409, "the contract is not open");
  if (!doc.recurrence && doc.dueAt && doc.dueAt.getTime() <= Date.now()) {
    throw new ContractError("closed", 409, "the contract has expired");
  }
}

function releaseAtFor(doc: DbContract, from: Date): Date | undefined {
  if (doc.kind === "patrol" || doc.releaseAfterDays <= 0) return undefined;
  return new Date(from.getTime() + doc.releaseAfterDays * DAY_MS);
}

export type TakeInput = { promised?: number | string | null; slotIds?: string[] | null };

/** S'engage sur un contrat, ou met à jour sa promesse et ses créneaux. */
export async function takeContract(actor: Actor, id: string, input: TakeInput): Promise<OrgContract> {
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

async function ensurePart(actor: Actor, doc: DbContract, input: TakeInput): Promise<DbPart> {
  const now = new Date();
  let promised = optionalNumber(input.promised, "promised", { min: 0, max: doc.target });
  if (doc.mode === "solo") promised ??= doc.target;
  if (doc.perPlayerCap !== undefined && promised !== undefined && promised > doc.perPlayerCap) {
    throw new ContractError("cap", 409, `at most ${doc.perPlayerCap} per player`);
  }
  const slotIds = Array.isArray(input.slotIds)
    ? [...new Set(input.slotIds.filter((one): one is string => typeof one === "string"))]
    : [];
  if (slotIds.length > 0 && doc.kind !== "patrol") invalid("only a patrol has slots");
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
      const other = await parts().countDocuments({ contractId: doc.id, cycle: doc.cycle, status: "ACTIVE" });
      if (other > 0) throw new ContractError("taken", 409, "someone else took this contract");
    }
    if (doc.mode === "team" && doc.maxParticipants !== undefined) {
      const count = await parts().countDocuments({ contractId: doc.id, cycle: doc.cycle, status: "ACTIVE" });
      if (count >= doc.maxParticipants) throw new ContractError("full", 409, "the contract has all its participants");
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
          .find({ contractId: doc.id, cycle: doc.cycle, status: "ACTIVE" }, { projection: { _id: 1 } })
          .sort({ createdAt: 1, _id: 1 })
          .toArray();
        if (after.slice(doc.maxParticipants).some((one) => one._id.equals(created._id))) {
          await parts().deleteOne({ _id: created._id });
          throw new ContractError("full", 409, "the contract has all its participants");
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
      if (!again) throw new ContractError("taken", 409, "someone else took this contract");
      part = again;
    }
    part ??= created;
  } else if (promised !== undefined) {
    await parts().updateOne({ _id: part._id }, { $set: { promised: roundQty(promised), updatedAt: now } });
    part.promised = roundQty(promised);
  }

  const newSlots = slotIds.filter((slotId) => !part!.slotIds.includes(slotId));
  for (const slotId of newSlots) {
    const taken = await contracts().updateOne(
      { _id: doc._id, slots: { $elemMatch: { id: slotId, takenBy: { $exists: false } } } },
      { $set: { "slots.$[slot].takenBy": { id: actor.id, name: actor.name }, updatedAt: now } },
      { arrayFilters: [{ "slot.id": slotId }] },
    );
    if (taken.modifiedCount === 0) throw new ContractError("slotTaken", 409, "this slot is already taken");
    await parts().updateOne({ _id: part._id }, { $addToSet: { slotIds: slotId }, $set: { updatedAt: now } });
    part.slotIds.push(slotId);
  }
  return part;
}

/** Quitte un contrat : la promesse et les créneaux se libèrent, les livraisons restent. */
export async function leaveContract(actor: Actor, id: string, slotId?: string): Promise<void> {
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
  if (left.modifiedCount === 0) throw new ContractError("notYours", 404, "you are not engaged on this contract");
  await freeSlotsOf(id, actor.id);
}

// ─── Livraisons ──────────────────────────────────────────────────────────────

export type DeliveryInput = {
  quantity?: number | string;
  quality?: number | string | null;
  how?: string;
  note?: string | null;
  inventoryItemId?: string | null;
  slotId?: string | null;
  proof?: {
    gameLog?: { missionTitle?: string; runId?: string | null; at?: string } | null;
    patrol?: { start?: string; end?: string; fixes?: Fix[] } | null;
  } | null;
};

function distanceKm(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) / 1000;
}

/** Les relevés d'une patrouille, rapprochés du lieu : ce qui aide le validateur. */
async function patrolProof(
  raw: NonNullable<NonNullable<DeliveryInput["proof"]>["patrol"]>,
  doc: DbContract,
): Promise<NonNullable<DbDelivery["proof"]>["patrol"]> {
  const start = optionalDate(raw.start, "proof.patrol.start");
  const end = optionalDate(raw.end, "proof.patrol.end");
  if (!start || !end || end < start) invalid("a patrol proof needs a start and an end");
  const fixes = Array.isArray(raw.fixes) ? raw.fixes.slice(0, MAX_FIXES) : [];
  const valid = fixes.filter(
    (fix) =>
      fix &&
      [fix.x, fix.y, fix.z, fix.at].every((value) => typeof value === "number" && Number.isFinite(value)),
  );
  const proof: NonNullable<NonNullable<DbDelivery["proof"]>["patrol"]> = { start, end, fixes: valid.length };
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
    : (optionalNumber(input.quantity, "quantity", { min: 1, max: doc.target, integer: true }) ?? 1);
  if (quantity === undefined) invalid("quantity is required");
  if (counted && !doc.unit && !Number.isInteger(quantity)) invalid("a count of objects is a whole number");
  const quality = counted
    ? optionalNumber(input.quality, "quality", { min: 0, max: 1000, integer: true })
    : undefined;
  if (doc.minQuality !== undefined && quality !== undefined && quality < doc.minQuality) {
    invalid(`quality is below the contract's minimum of ${doc.minQuality}`);
  }
  const how = input.how ?? "deposit";
  if (!isDeliveryHow(how)) invalid("how must be deposit, hand, parcel or other");
  const note = optionalText(input.note, "note", MAX_DELIVERY_NOTE);

  let lotName: string | undefined;
  let inventoryItemId: string | undefined;
  if (input.inventoryItemId) {
    if (!counted) invalid("only a collect takes an inventory lot");
    if (typeof input.inventoryItemId !== "string" || !ObjectId.isValid(input.inventoryItemId)) invalid("unknown lot");
    const lot = await db
      .db()
      .collection("inventoryItems")
      .findOne(
        { _id: new ObjectId(input.inventoryItemId), userId: actor.id.toHexString() },
        { projection: { name: 1, quantity: 1, unit: 1 } },
      );
    if (!lot) invalid("unknown lot");
    const available = inContractUnit(lot as unknown as Lot, doc.unit);
    if (available === null) invalid("this lot is not counted in the contract's unit");
    if (available < quantity) invalid("the lot holds less than the declared quantity");
    lotName = lot.name as string;
    inventoryItemId = input.inventoryItemId;
  }

  let slotId: string | undefined;
  if (doc.kind === "patrol" && doc.slots?.length) {
    if (typeof input.slotId !== "string" || !doc.slots.some((slot) => slot.id === input.slotId)) {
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
    if (already > 0) throw new ContractError("slotTaken", 409, "this slot is already declared");
  }

  let gameLog: NonNullable<DbDelivery["proof"]>["gameLog"];
  if (input.proof?.gameLog) {
    const missionTitle = optionalText(input.proof.gameLog.missionTitle, "proof.gameLog.missionTitle", 200);
    const at = optionalDate(input.proof.gameLog.at, "proof.gameLog.at") ?? now;
    const runId = optionalText(input.proof.gameLog.runId, "proof.gameLog.runId", 100);
    if (missionTitle) gameLog = { missionTitle, ...(runId && { runId }), at };
  }
  const patrol =
    doc.kind === "patrol" && input.proof?.patrol ? await patrolProof(input.proof.patrol, doc) : undefined;

  // Une mission partagée en jeu compte une seule fois : un même identifiant de partie,
  // déjà déclaré sur ce contrat par un membre de l'équipe, est refusé.
  const runId = doc.kind === "mission" ? gameLog?.runId : undefined;
  if (runId) {
    const counted = await deliveries().findOne(
      { contractId: id, runId, status: { $in: ["PENDING", "VALIDATED"] } },
      { projection: { userName: 1 } },
    );
    if (counted) {
      throw new ContractError("missionCounted", 409, `this mission run was already declared by ${counted.userName}`);
    }
  }

  const today = await deliveries().countDocuments({
    userId: actor.id,
    createdAt: { $gt: new Date(now.getTime() - DAY_MS) },
  });
  if (today >= MAX_DELIVERIES_PER_DAY) {
    throw new ContractError("tooMany", 429, `at most ${MAX_DELIVERIES_PER_DAY} deliveries a day`);
  }

  if (doc.perPlayerCap !== undefined) {
    const mine = (await tallies([doc])).get(doc.id)?.byUser.get(String(actor.id));
    if ((mine?.validated ?? 0) + (mine?.pending ?? 0) + quantity > doc.perPlayerCap) {
      throw new ContractError("cap", 409, `at most ${doc.perPlayerCap} per player`);
    }
  }

  // Déclarer engage : un contrat individuel libre est pris, une équipe s'agrandit.
  const part = await ensurePart(actor, doc, { slotIds: slotId ? [slotId] : [] });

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
    ...((gameLog || patrol) && { proof: { ...(gameLog && { gameLog }), ...(patrol && { patrol }) } }),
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
      throw new ContractError("missionCounted", 409, "this mission run was already declared");
    }
    throw error;
  }
  await parts().updateOne(
    { _id: part._id },
    {
      $set: { lastActivityAt: now, updatedAt: now, ...(releaseAtFor(doc, now) && { releaseAt: releaseAtFor(doc, now) }) },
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
async function takeFromLot(delivery: DbDelivery, doc: DbContract, quantity: number) {
  if (!delivery.inventoryItemId || !ObjectId.isValid(delivery.inventoryItemId)) return;
  const items = db.db().collection("inventoryItems");
  const lot = await items.findOne(
    { _id: new ObjectId(delivery.inventoryItemId), userId: delivery.userId.toHexString() },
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
  await removeFromLot(delivery.userId.toHexString(), delivery.inventoryItemId, delta);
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
    if (!delivery.userId.equals(actor.id)) throw new ContractError("notYours", 403, "only its author withdraws a delivery");
    const updated = await deliveries().findOneAndUpdate(
      { _id: delivery._id, status: "PENDING" },
      { $set: { status: "WITHDRAWN", updatedAt: now } },
      { returnDocument: "after" },
    );
    if (!updated) throw new ContractError("alreadyReviewed", 409, "the delivery was already reviewed");
    return toDelivery(updated, await avatarsOf([updated.userId]));
  }

  if (!canReview(doc, actor.id, isEditor)) {
    throw new ContractError("notReviewer", 403, "only the receiver or an editor reviews deliveries");
  }
  if (!isEditor && delivery.userId.equals(actor.id)) {
    // Un réceptionnaire ne valide ni ne paie ses propres livraisons : un éditeur s'en charge.
    throw new ContractError("notReviewer", 403, "a receiver does not review their own deliveries");
  }

  if (action === "pay") {
    const updated = await deliveries().findOneAndUpdate(
      { _id: delivery._id, status: "VALIDATED", paidAt: { $exists: false } },
      { $set: { paidAt: now, updatedAt: now } },
      { returnDocument: "after" },
    );
    if (!updated) throw new ContractError("alreadyReviewed", 409, "the delivery is not validated, or already paid");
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
    if (!updated) throw new ContractError("alreadyReviewed", 409, "the delivery was already reviewed");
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

  if (action !== "validate") invalid("action must be validate, refuse, pay or withdraw");
  const quantity =
    optionalNumber(input.quantity, "quantity", { min: 0.01, max: delivery.quantity }) ?? delivery.quantity;
  if (doc.kind !== "collect" && !Number.isInteger(quantity)) invalid("quantity must be a whole number");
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
  if (!updated) throw new ContractError("alreadyReviewed", 409, "the delivery was already reviewed");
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
        const targets = [...new Map([...engaged, doc.createdBy.id].map((one) => [String(one), one])).values()]
          .filter((one) => !one.equals(actor.id));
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

// ─── Notifications ───────────────────────────────────────────────────────────

async function notify(userIds: ObjectId[], fields: Omit<DbNotice, "_id" | "userId" | "at">) {
  if (userIds.length === 0) return;
  const at = new Date();
  await notices().insertMany(userIds.map((userId) => ({ _id: new ObjectId(), userId, at, ...fields })));
}

/** Prévient les membres d'un nouveau contrat, sauf l'auteur et ceux qui l'ont coupé. */
async function announce(doc: DbContract, org: OrgAccess["org"]) {
  const ids = org.members.map((member) => member.userId).filter((id) => !id.equals(doc.createdBy.id));
  if (ids.length === 0) return;
  const muted = new Set(
    (await users().find({ _id: { $in: ids }, jobAlertsOff: true }, { projection: { _id: 1 } }).toArray()).map(
      (user) => String(user._id),
    ),
  );
  await notify(
    ids.filter((id) => !muted.has(String(id))).slice(0, MAX_NOTIFIED),
    {
      type: "contract",
      orgId: doc.orgId,
      orgName: org.name,
      contractId: doc.id,
      actorName: doc.createdBy.name,
      summary: doc.title,
      ...(doc.kind === "collect" && { quantity: doc.target }),
    },
  );
}

export async function getJobAlertsOff(userId: ObjectId): Promise<boolean> {
  const user = await users().findOne({ _id: userId }, { projection: { jobAlertsOff: 1 } });
  return user?.jobAlertsOff === true;
}

export async function setJobAlertsOff(userId: ObjectId, off: boolean) {
  await users().updateOne(
    { _id: userId },
    off ? { $set: { jobAlertsOff: true } } : { $unset: { jobAlertsOff: "" } },
  );
}

function toNotice(doc: DbNotice): ContractNotice {
  return {
    id: String(doc._id),
    type: doc.type,
    orgId: doc.orgId,
    ...(doc.orgName && { orgName: doc.orgName }),
    contractId: doc.contractId,
    ...(doc.deliveryId && { deliveryId: doc.deliveryId }),
    actorName: doc.actorName,
    summary: doc.summary,
    ...(doc.quantity !== undefined && { quantity: doc.quantity }),
    ...(doc.merit !== undefined && { merit: doc.merit }),
    ...(doc.reason && { reason: doc.reason }),
    at: doc.at.toISOString(),
    seen: !!doc.seenAt,
    path: contractPath(doc.orgId, doc.contractId, doc.deliveryId),
  };
}

/** La cloche du Job Board : les dernières activités, et combien sont nouvelles. */
export async function listJobNotices(userId: ObjectId): Promise<{ notices: ContractNotice[]; unseen: number }> {
  const [docs, unseen] = await Promise.all([
    notices().find({ userId }).sort({ at: -1 }).limit(30).toArray(),
    countUnseenJobNotices(userId),
  ]);
  return { notices: docs.map(toNotice), unseen };
}

export async function countUnseenJobNotices(userId: ObjectId): Promise<number> {
  return notices().countDocuments({ userId, seenAt: { $exists: false } });
}

export async function markJobNoticesSeen(userId: ObjectId) {
  await notices().updateMany({ userId, seenAt: { $exists: false } }, { $set: { seenAt: new Date() } });
}

/** Le délai laissé à une notice pour être écrite avant que l'app la lise. */
const NOTICE_SETTLE_MS = 5_000;
const APP_EVENTS_LIMIT = 50;

/**
 * Ce que l'app lit chaque minute : mes engagements, les contrats ouverts de
 * mes orgas (pour rapprocher le journal du jeu et l'inventaire), les nouvelles.
 */
export async function getAppJobBoard(actor: Actor, since?: string): Promise<AppJobBoardSummary> {
  const cutoff = new Date(Date.now() - NOTICE_SETTLE_MS);
  const sinceDate = since ? new Date(since) : null;
  const orgs = await myOrgIds(actor.id);
  await Promise.all(orgs.map((org) => maintain(org.id)));
  const orgIds = orgs.map((org) => org.id);
  const access = new Map(orgs.map((org) => [org.id, { name: org.name, editor: org.editor }]));
  const now = new Date();
  const [myContractIds, myPending, openDocs, events, unseen] = await Promise.all([
    parts().distinct("contractId", { userId: actor.id, status: "ACTIVE", orgId: { $in: orgIds } }),
    deliveries().distinct("contractId", { userId: actor.id, status: "PENDING", orgId: { $in: orgIds } }),
    contracts()
      .find({
        orgId: { $in: orgIds },
        status: "OPEN",
        $or: [{ dueAt: { $exists: false } }, { dueAt: { $gt: now } }, { recurrence: { $exists: true } }],
      })
      .sort({ priority: -1, createdAt: -1 })
      .limit(BOARD_LIMIT)
      .toArray(),
    sinceDate && !Number.isNaN(sinceDate.getTime()) && sinceDate < cutoff
      ? notices()
          .find({ userId: actor.id, at: { $gt: sinceDate, $lte: cutoff } })
          .sort({ at: 1 })
          .limit(APP_EVENTS_LIMIT)
          .toArray()
      : Promise.resolve([]),
    countUnseenJobNotices(actor.id),
  ]);
  const mineIds = new Set([...myContractIds, ...myPending]);
  const mineDocs = await contracts().find({ id: { $in: [...mineIds] } }).toArray();
  const [mine, open, reviewCounts] = await Promise.all([
    describe(mineDocs, actor.id, access, { withSupply: false }),
    describe(openDocs, actor.id, access, { withSupply: false }),
    Promise.all(orgs.map((org) => countToReview(actor.id, org.id, org.editor))),
  ]);
  const next =
    events.length === APP_EVENTS_LIMIT
      ? events[events.length - 1].at
      : sinceDate && sinceDate > cutoff
        ? sinceDate
        : cutoff;
  return {
    mine: sortBoard(mine),
    open: open
      .filter((one) => one.status === "OPEN" || one.myPart)
      .map(
        (one): AppOpenContract => ({
          id: one.id,
          orgId: one.orgId,
          orgName: one.orgName,
          kind: one.kind,
          mode: one.mode,
          title: one.title,
          ...(one.name && { name: one.name }),
          ...(one.unit && { unit: one.unit }),
          ...(one.minQuality !== undefined && { minQuality: one.minQuality }),
          ...(one.mission && { mission: one.mission }),
          ...(one.place && { place: one.place }),
          ...(one.slots && { slots: one.slots }),
          target: one.target,
          validated: one.validated,
          remaining: one.remaining,
          status: one.status,
          ...(one.myPart && { myPart: one.myPart }),
          ...(one.dueAt && { dueAt: one.dueAt }),
        }),
      ),
    toReview: reviewCounts.reduce((sum, count) => sum + count, 0),
    orgs: orgs.map((org, index) => ({
      id: org.id,
      name: org.name,
      isEditor: org.editor,
      toReview: reviewCounts[index],
    })),
    events: events.map(toNotice),
    unseen,
    now: next.toISOString(),
  };
}

/** Le résumé d'une quantité de contrat, pour les messages. */
export function contractSummary(doc: Pick<OrgContract, "target" | "unit" | "title">): string {
  return `${doc.title} (${contractQuantityLabel(doc.target, doc.unit)})`;
}

/** La cloche de la barre du haut : les nouvelles, et si le joueur est dans une orga. */
export async function jobBellState(userId: ObjectId): Promise<{ unseen: number; inOrg: boolean }> {
  const [unseen, orgs] = await Promise.all([
    countUnseenJobNotices(userId),
    organizations().countDocuments({ "members.userId": userId }, { limit: 1 }),
  ]);
  return { unseen, inOrg: orgs > 0 };
}
