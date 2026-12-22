/** La lecture du Job Board : le tableau, un contrat, la file à valider, le classement. */
import "server-only";
import { ObjectId } from "bson";
import { readableGameText } from "@/lib/game-text";
import db from "@/lib/db";
import { escapeRegex } from "@/lib/inventory";
import { displayUnit, toDisplayQty } from "@/lib/units";
import { roundQty } from "@/lib/utils";
import {
  type ContractActor,
  type ContractDelivery,
  type ContractDetail,
  type ContractKind,
  type ContractPart,
  type ContractStatus,
  type ContractSupply,
  type ContractUnit,
  type DeliveryProof,
  type DeliveryStatus,
  type JobBoardSummary,
  type JobBoardTab,
  type MeritRow,
  type OrgContract,
  type ReviewItem,
  contractQuantityLabel,
} from "@/types/job-board";
import {
  type Actor,
  BOARD_LIMIT,
  DAY_MS,
  DONE_KEPT_DAYS,
  type DbContract,
  type DbDelivery,
  type DbPart,
  type OrgAccess,
  canReview,
  contractFor,
  contracts,
  deliveries,
  invalid,
  orgAccess,
  parts,
  users,
} from "@/lib/job-board/store";
import { maintain } from "@/lib/job-board/upkeep";

// ─── Lecture ─────────────────────────────────────────────────────────────────

function statusOf(
  doc: DbContract,
  soloTaken: boolean,
  now = Date.now(),
): ContractStatus {
  if (doc.status !== "OPEN") return doc.status;
  if (!doc.recurrence && doc.dueAt && doc.dueAt.getTime() <= now)
    return "EXPIRED";
  if (doc.mode === "solo" && soloTaken) return "TAKEN";
  return "OPEN";
}

type Tally = {
  validated: number;
  pending: number;
  byUser: Map<string, { validated: number; pending: number }>;
};

/** Le validé et l'en-attente de chaque contrat, pour son cycle en cours. */
export async function tallies(docs: DbContract[]): Promise<Map<string, Tally>> {
  const result = new Map<string, Tally>();
  if (docs.length === 0) return result;
  const rows = await deliveries()
    .aggregate<{
      _id: {
        contractId: string;
        cycle: number;
        status: DeliveryStatus;
        userId: ObjectId;
      };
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
          _id: {
            contractId: "$contractId",
            cycle: "$cycle",
            status: "$status",
            userId: "$userId",
          },
          quantity: {
            $sum: {
              $cond: [
                { $eq: ["$status", "VALIDATED"] },
                "$validatedQuantity",
                "$quantity",
              ],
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

export type Lot = {
  _id: ObjectId;
  name: string;
  quality?: number;
  quantity: number;
  unit?: string;
  locationId: string;
};

/** Ce qu'un lot vaut dans l'unité d'un contrat, ou rien s'il ne s'y compte pas. */
export function inContractUnit(
  lot: Pick<Lot, "quantity" | "unit">,
  unit: ContractUnit | undefined,
): number | null {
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
      {
        projection: {
          name: 1,
          quality: 1,
          quantity: 1,
          unit: 1,
          locationId: 1,
        },
      },
    )
    .limit(500)
    .toArray();
  return docs as unknown as Lot[];
}

function lotCounts(lot: Lot, doc: DbContract): number | null {
  if (lot.name.trim().toLowerCase() !== doc.nameKey) return null;
  if (
    doc.minQuality !== undefined &&
    (lot.quality === undefined || lot.quality < doc.minQuality)
  ) {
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
    .find(
      { _id: { $in: valid.map((id) => new ObjectId(id)) } },
      { projection: { name: 1 } },
    )
    .toArray();
  return new Map(docs.map((doc) => [String(doc._id), doc.name as string]));
}

/** « Vous en avez » : ce que les lots du lecteur couvrent de chaque collecte. */
async function supplies(
  viewerId: ObjectId,
  docs: DbContract[],
): Promise<Map<string, ContractSupply>> {
  const collects = docs.filter((doc) => doc.kind === "collect" && doc.nameKey);
  const lots = await lotsOf(viewerId, [
    ...new Set(collects.map((doc) => doc.nameKey!)),
  ]);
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
      if (lot.quality !== undefined)
        quality = Math.max(quality ?? 0, lot.quality);
      if (amount > size) {
        size = amount;
        biggestOf.set(doc.id, lot);
      }
    }
    if (quantity > 0)
      result.set(doc.id, {
        quantity: roundQty(quantity),
        ...(quality !== undefined && { quality }),
      });
  }
  const names = await locationNames(
    [...biggestOf.values()].map((lot) => lot.locationId),
  );
  for (const [id, lot] of biggestOf) {
    const name = names.get(lot.locationId);
    if (name && result.has(id)) result.get(id)!.locationName = name;
  }
  return result;
}

export async function avatarsOf(ids: ObjectId[]): Promise<Map<string, string>> {
  const unique = [...new Map(ids.map((id) => [String(id), id])).values()];
  if (unique.length === 0) return new Map();
  const docs = await users()
    .find({ _id: { $in: unique } }, { projection: { avatar: 1 } })
    .toArray();
  return new Map(
    docs.flatMap((doc) => (doc.avatar ? [[String(doc._id), doc.avatar]] : [])),
  );
}

function actorOf(
  person: { id: ObjectId; name: string },
  avatars: Map<string, string>,
): ContractActor {
  const avatar = avatars.get(String(person.id));
  return {
    id: String(person.id),
    name: person.name,
    ...(avatar && { avatar }),
  };
}

/** Les contrats en clair pour un lecteur : avancement, sa part, ses droits, « Vous en avez ». */
export async function describe(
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
    withSupply
      ? supplies(viewerId, docs)
      : Promise.resolve(new Map<string, ContractSupply>()),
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
        return (
          sum +
          Math.max(
            0,
            part.promised - (done?.validated ?? 0) - (done?.pending ?? 0),
          )
        );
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
          ...(slot.takenBy && {
            takenBy: { id: String(slot.takenBy.id), name: slot.takenBy.name },
          }),
        })),
      }),
      target: doc.target,
      ...(doc.perPlayerCap !== undefined && { perPlayerCap: doc.perPlayerCap }),
      ...(doc.maxParticipants !== undefined && {
        maxParticipants: doc.maxParticipants,
      }),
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

export function toDelivery(
  doc: DbDelivery,
  avatars: Map<string, string>,
): ContractDelivery {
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
    ...(doc.validatedQuantity !== undefined && {
      validatedQuantity: doc.validatedQuantity,
    }),
    ...(doc.reason && { reason: doc.reason }),
    ...(doc.merit !== undefined && { merit: doc.merit }),
    ...(doc.reward !== undefined && { reward: doc.reward }),
    ...(doc.reviewer && {
      reviewedBy: { id: String(doc.reviewer.id), name: doc.reviewer.name },
    }),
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

export function sortBoard(list: OrgContract[]): OrgContract[] {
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
      {
        $or: [
          { dueAt: { $exists: false } },
          { dueAt: { $gt: now } },
          { recurrence: { $exists: true } },
        ],
      },
    ];
  } else if (tab === "done") {
    query.updatedAt = {
      $gt: new Date(now.getTime() - DONE_KEPT_DAYS * DAY_MS),
    };
    query.$and = [
      {
        $or: [
          { status: { $in: ["FILLED", "CLOSED"] } },
          {
            status: "OPEN",
            recurrence: { $exists: false },
            dueAt: { $lte: now },
          },
        ],
      },
    ];
  } else if (tab === "mine") {
    const [myParts, myPending] = await Promise.all([
      parts().distinct("contractId", {
        orgId,
        userId: actor.id,
        status: "ACTIVE",
      }),
      deliveries().distinct("contractId", {
        orgId,
        userId: actor.id,
        status: "PENDING",
      }),
    ]);
    query.id = { $in: [...new Set([...myParts, ...myPending])] };
  } else if (tab === "review") {
    const waiting = await deliveries().distinct("contractId", {
      orgId,
      status: "PENDING",
    });
    query.id = { $in: waiting };
    if (!access.isEditor) query["receiver.id"] = actor.id;
  }
  const docs = await contracts()
    .find(query)
    .sort({ updatedAt: -1 })
    .limit(BOARD_LIMIT)
    .toArray();
  const accessMap = new Map([
    [orgId, { name: access.org.name, editor: access.isEditor }],
  ]);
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

export async function countToReview(
  userId: ObjectId,
  orgId: string,
  isEditor: boolean,
): Promise<number> {
  if (isEditor)
    return deliveries().countDocuments({ orgId, status: "PENDING" });
  const mineToReview = await contracts().distinct("id", {
    orgId,
    "receiver.id": userId,
  });
  if (mineToReview.length === 0) return 0;
  return deliveries().countDocuments({
    contractId: { $in: mineToReview },
    status: "PENDING",
    userId: { $ne: userId },
  });
}

/** La file « À valider » : les livraisons en attente que le lecteur peut trancher. */
export async function listReviewQueue(
  actor: Actor,
  orgId: string,
): Promise<ReviewItem[]> {
  const access = await orgAccess(orgId, actor.id);
  const reviewable = access.isEditor
    ? undefined
    : await contracts().distinct("id", { orgId, "receiver.id": actor.id });
  const pending = await deliveries()
    .find({
      orgId,
      status: "PENDING",
      ...(reviewable && { contractId: { $in: reviewable } }),
    })
    .sort({ createdAt: 1 })
    .limit(200)
    .toArray();
  const docs = await contracts()
    .find({ id: { $in: [...new Set(pending.map((one) => one.contractId))] } })
    .toArray();
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const accessMap = new Map([
    [orgId, { name: access.org.name, editor: access.isEditor }],
  ]);
  const described = new Map(
    (await describe(docs, actor.id, accessMap, { withSupply: false })).map(
      (one) => [one.id, one],
    ),
  );
  const avatars = await avatarsOf(pending.map((one) => one.userId));
  return pending.flatMap((one) => {
    const doc = byId.get(one.contractId);
    const contract = described.get(one.contractId);
    if (!doc || !contract || !canReview(doc, actor.id, access.isEditor))
      return [];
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
export async function getContractDetail(
  actor: Actor,
  id: string,
): Promise<ContractDetail> {
  const first = await contractFor(id, actor.id);
  await maintain(first.doc.orgId);
  const doc = (await contracts().findOne({ id })) ?? first.doc;
  const accessMap = new Map([
    [doc.orgId, { name: first.org.name, editor: first.isEditor }],
  ]);
  const [[contract], engaged, delivered] = await Promise.all([
    describe([doc], actor.id, accessMap, { withSupply: false }),
    parts()
      .find({ contractId: id, cycle: doc.cycle, status: "ACTIVE" })
      .sort({ createdAt: 1 })
      .toArray(),
    deliveries()
      .find({
        contractId: id,
        $or: [{ cycle: doc.cycle }, { status: "PENDING" }],
      })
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
    if (one.status === "VALIDATED")
      entry.validated = roundQty(
        entry.validated + (one.validatedQuantity ?? 0),
      );
    if (one.status === "PENDING")
      entry.pending = roundQty(entry.pending + one.quantity);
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
      .filter(
        (entry): entry is { lot: Lot; amount: number } => entry.amount !== null,
      );
    const names = await locationNames(
      mine.map((entry) => entry.lot.locationId),
    );
    lots = mine.map(({ lot, amount }) => ({
      id: String(lot._id),
      name: lot.name,
      quantity: amount,
      ...(lot.quality !== undefined && { quality: lot.quality }),
      ...(names.get(lot.locationId) && {
        locationName: names.get(lot.locationId),
      }),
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
      {
        $match: {
          orgId,
          status: "VALIDATED",
          reviewedAt: { $gte: start, $lt: end },
        },
      },
      {
        $group: {
          _id: "$userId",
          name: { $last: "$userName" },
          merit: { $sum: { $ifNull: ["$merit", 0] } },
          deliveries: { $sum: 1 },
          reward: { $sum: { $ifNull: ["$reward", 0] } },
          unpaid: {
            $sum: {
              $cond: [
                { $ifNull: ["$paidAt", false] },
                0,
                { $ifNull: ["$reward", 0] },
              ],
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

/** Le résumé d'une quantité de contrat, pour les messages. */
export function contractSummary(
  doc: Pick<OrgContract, "target" | "unit" | "title">,
): string {
  return `${doc.title} (${contractQuantityLabel(doc.target, doc.unit)})`;
}
