/** Publier et modifier un contrat. */
import "server-only";
import { randomUUID } from "node:crypto";
import { ObjectId } from "bson";
import db from "@/lib/db";
import { getItemBySlug } from "@/lib/items";
import { escapeRegex } from "@/lib/inventory";
import { PUBLIC_PLACES } from "@/lib/places";
import { roundQty } from "@/lib/utils";
import { ACTIVE_MISSION } from "@/lib/data/missions";
import {
  type ContractReward,
  type ContractUnit,
  DEFAULT_MERIT_PER_UNIT,
  DEFAULT_RELEASE_AFTER_DAYS,
  MAX_CONTRACT_NOTE,
  MAX_CONTRACT_TARGET,
  MAX_CONTRACT_TITLE,
  MAX_MERIT_PER_UNIT,
  MAX_OPEN_CONTRACTS,
  MAX_REWARD,
  MAX_SLOTS,
  type OrgContract,
  RECURRENCE_DAYS,
  RELEASE_AFTER_DAYS,
  type RecurrenceDays,
  isContractKind,
  isContractMode,
  isContractUnit,
} from "@/types/job-board";
import {
  type Actor,
  ContractError,
  DAY_MS,
  type DbContract,
  type DbSlot,
  MAX_SLOT_HOURS,
  type OrgAccess,
  contractFor,
  contracts,
  invalid,
  optionalNumber,
  optionalText,
  orgAccess,
  users,
} from "@/lib/job-board/store";
import { announce } from "@/lib/job-board/notices";
import { describe, tallies } from "@/lib/job-board/read";

export function optionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" && typeof value !== "number")
    invalid(`${field} must be a date`);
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
  return doc
    ? {
        slug: doc.slug as string,
        name: doc.name as string,
        kind: doc.kind as string,
      }
    : null;
}

async function missionOf(missionId: unknown): Promise<DbContract["mission"]> {
  if (typeof missionId !== "string" || !ObjectId.isValid(missionId))
    invalid("missionId is required");
  const doc = await db
    .db()
    .collection("missions")
    .findOne(
      { _id: new ObjectId(missionId), ...ACTIVE_MISSION },
      { projection: { title: 1, gameIds: 1, id: 1 } },
    );
  if (!doc) invalid("unknown mission: find it with search_missions");
  const gameIds = [
    ...new Set([
      ...((doc.gameIds as string[] | undefined) ?? []),
      ...(doc.id ? [doc.id as string] : []),
    ]),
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

function slotsOf(
  raw: ContractInput["slots"],
  previous?: DbSlot[],
): DbSlot[] | undefined {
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
    const kept = slot.id
      ? previous?.find((one) => one.id === slot.id)
      : undefined;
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
    const amount = optionalNumber(raw.amount, "reward.amount", {
      min: 1,
      max: MAX_REWARD,
      integer: true,
    });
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
  if (raw === undefined || raw === null || raw === "")
    return { id: fallback.id, name: fallback.name };
  if (typeof raw !== "string" || !ObjectId.isValid(raw))
    invalid("unknown receiver");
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
    invalid(
      `recurrence.periodDays must be one of ${RECURRENCE_DAYS.join(", ")}`,
    );
  }
  const nextAt =
    dueAt && dueAt > now
      ? dueAt
      : new Date(now.getTime() + periodDays * DAY_MS);
  return {
    periodDays: periodDays as RecurrenceDays,
    nextAt,
    carryOver: raw.carryOver === true,
  };
}

async function checkOpenLimit(orgId: string) {
  // Un contrat ponctuel échu reste « OPEN » en base (EXPIRED est calculé) : il ne compte plus.
  const open = await contracts().countDocuments({
    orgId,
    status: "OPEN",
    $or: [
      { dueAt: { $exists: false } },
      { dueAt: { $gt: new Date() } },
      { recurrence: { $exists: true } },
    ],
  });
  if (open >= MAX_OPEN_CONTRACTS) {
    throw new ContractError(
      "tooMany",
      429,
      `at most ${MAX_OPEN_CONTRACTS} open contracts per organization`,
    );
  }
}

/** Publie un contrat ; réservé aux éditeurs. */
export async function createContract(
  actor: Actor,
  orgId: string,
  input: ContractInput,
): Promise<OrgContract> {
  const access = await orgAccess(orgId, actor.id);
  if (!access.isEditor)
    throw new ContractError("notEditor", 403, "only editors publish contracts");
  const kind = input.kind;
  if (!isContractKind(kind))
    invalid("kind must be collect, mission, patrol or task");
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
      if (!isContractUnit(input.unit))
        invalid("unit must be SCU, cSCU or none");
      unit = input.unit;
    } else if (
      item?.kind === "resource" &&
      input.unit !== null &&
      input.unit !== ""
    ) {
      unit = "SCU";
    }
    minQuality = optionalNumber(input.minQuality, "minQuality", {
      min: 0,
      max: 1000,
      integer: true,
    });
  } else if (kind === "mission") {
    mission = await missionOf(input.missionId);
  } else if (kind === "patrol") {
    place = await placeOf(input.placeSlug, orgId);
    slots = slotsOf(input.slots);
  }
  let target = optionalNumber(input.target, "target", {
    min: 0.01,
    max: MAX_CONTRACT_TARGET,
  });
  if (kind === "patrol" && slots && slots.length > 0) target = slots.length;
  target ??= kind === "collect" ? undefined : 1;
  if (target === undefined) invalid("target is required");
  if ((kind !== "collect" || !unit) && !Number.isInteger(target))
    invalid("target must be a whole number");

  const dueAt = optionalDate(input.dueAt, "dueAt");
  if (dueAt && dueAt <= now && !input.recurrence)
    invalid("dueAt is in the past");
  const releaseAfterDays = Number(
    input.releaseAfterDays ?? DEFAULT_RELEASE_AFTER_DAYS,
  );
  if (!(RELEASE_AFTER_DAYS as readonly number[]).includes(releaseAfterDays)) {
    invalid(`releaseAfterDays must be one of ${RELEASE_AFTER_DAYS.join(", ")}`);
  }
  const perPlayerCap =
    mode === "team"
      ? optionalNumber(input.perPlayerCap, "perPlayerCap", {
          min: 0.01,
          max: MAX_CONTRACT_TARGET,
        })
      : undefined;
  const maxParticipants =
    mode === "team"
      ? optionalNumber(input.maxParticipants, "maxParticipants", {
          min: 1,
          max: 500,
          integer: true,
        })
      : undefined;
  const meritPerUnit =
    optionalNumber(input.meritPerUnit, "meritPerUnit", {
      min: 0,
      max: MAX_MERIT_PER_UNIT,
    }) ?? DEFAULT_MERIT_PER_UNIT[kind];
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
  if (!isEditor)
    throw new ContractError("notEditor", 403, "only editors change contracts");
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
    const minQuality = optionalNumber(input.minQuality, "minQuality", {
      min: 0,
      max: 1000,
      integer: true,
    });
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
  if (
    input.target !== undefined &&
    !(doc.kind === "patrol" && nextSlots?.length)
  ) {
    const value = optionalNumber(input.target, "target", {
      min: 0.01,
      max: MAX_CONTRACT_TARGET,
    });
    if (value === undefined) invalid("target cannot be empty");
    if ((doc.kind !== "collect" || !doc.unit) && !Number.isInteger(value))
      invalid("target must be a whole number");
    target = roundQty(value);
  }
  set.target = target;
  if (doc.mode === "team" && input.perPlayerCap !== undefined) {
    const cap = optionalNumber(input.perPlayerCap, "perPlayerCap", {
      min: 0.01,
      max: MAX_CONTRACT_TARGET,
    });
    if (cap === undefined) unset.perPlayerCap = "";
    else set.perPlayerCap = cap;
  }
  if (doc.mode === "team" && input.maxParticipants !== undefined) {
    const max = optionalNumber(input.maxParticipants, "maxParticipants", {
      min: 1,
      max: 500,
      integer: true,
    });
    if (max === undefined) unset.maxParticipants = "";
    else set.maxParticipants = max;
  }
  if (input.releaseAfterDays !== undefined) {
    const days = Number(input.releaseAfterDays);
    if (!(RELEASE_AFTER_DAYS as readonly number[]).includes(days)) {
      invalid(
        `releaseAfterDays must be one of ${RELEASE_AFTER_DAYS.join(", ")}`,
      );
    }
    set.releaseAfterDays = days;
  }
  if (input.receiverId !== undefined && input.receiverId !== null) {
    set.receiver = await receiverOf(input.receiverId, { org, isEditor }, actor);
  }
  if (input.reward !== undefined) set.reward = rewardOf(input.reward);
  if (input.meritPerUnit !== undefined && input.meritPerUnit !== null) {
    set.meritPerUnit = optionalNumber(input.meritPerUnit, "meritPerUnit", {
      min: 0,
      max: MAX_MERIT_PER_UNIT,
    })!;
  }
  if (input.priority !== undefined) set.priority = input.priority === true;
  const dueAt =
    input.dueAt !== undefined ? optionalDate(input.dueAt, "dueAt") : undefined;
  if (input.recurrence !== undefined) {
    if (input.recurrence === null) unset.recurrence = "";
    else {
      const period = Number(input.recurrence.periodDays);
      const sameNext =
        doc.recurrence && doc.recurrence.periodDays === period && !dueAt
          ? doc.recurrence.nextAt
          : undefined;
      const recurrence = recurrenceOf(
        input.recurrence,
        dueAt ?? sameNext,
        now,
      )!;
      set.recurrence = recurrence;
      unset.dueAt = "";
    }
  }
  if (
    input.dueAt !== undefined &&
    !set.recurrence &&
    !(doc.recurrence && input.recurrence === undefined)
  ) {
    if (dueAt && dueAt <= now) invalid("dueAt is in the past");
    if (dueAt) set.dueAt = dueAt;
    else unset.dueAt = "";
  }

  // Un objectif relevé rouvre un contrat rempli ; abaissé, il peut le remplir.
  const nextStatus =
    (set.status as DbContract["status"] | undefined) ?? doc.status;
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
