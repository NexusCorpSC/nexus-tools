/** Les documents du Job Board, ses réglages et qui y a accès. */
import "server-only";
import { ObjectId } from "bson";
import db from "@/lib/db";
import { type DbOrganization, organizations } from "@/lib/orgs";
import type {
  ContractErrorCode,
  ContractKind,
  ContractMode,
  ContractNoticeType,
  ContractReward,
  ContractUnit,
  DeliveryHow,
  DeliveryStatus,
  PartStatus,
  RecurrenceDays,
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

export type DbSlot = {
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

export type DbPart = {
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

export type DbDelivery = {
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
    patrol?: {
      start: Date;
      end: Date;
      fixes: number;
      nearKm?: number;
      nearFixes?: number;
    };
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

export type DbNotice = {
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

export const contracts = () => db.db().collection<DbContract>("orgContracts");
export const parts = () => db.db().collection<DbPart>("contractParts");
export const deliveries = () =>
  db.db().collection<DbDelivery>("contractDeliveries");
export const notices = () => db.db().collection<DbNotice>("contractNotices");
export const users = () =>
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

export const DAY_MS = 24 * 60 * 60 * 1000;
/** Deux déclarations d'une même mission à moins de ce délai : sans doute la même partie. */
export const NEAR_DELIVERY_MS = 15 * 60 * 1000;
/** Un contrat terminé reste listé parmi « Terminés » ce temps-là. */
export const DONE_KEPT_DAYS = 60;
export const MAX_NOTIFIED = 1000;
export const MAX_FIXES = 2000;
export const MAX_SLOT_HOURS = 24;
export const BOARD_LIMIT = 100;
/** Une passe de maintenance par orga et par instance, au plus toutes les 20 s. */
export const MAINTAIN_EVERY_MS = 20_000;

// ─── Accès ───────────────────────────────────────────────────────────────────

export type OrgAccess = {
  org: Pick<DbOrganization, "_id" | "name" | "members">;
  isEditor: boolean;
};

export async function orgAccess(
  orgId: string,
  userId: ObjectId,
): Promise<OrgAccess> {
  const org = await organizations().findOne(
    { _id: orgId },
    { projection: { name: 1, members: 1 } },
  );
  const member = org?.members.find((one) => one.userId.equals(userId));
  if (!org || !member) {
    throw new ContractError(
      "notMember",
      403,
      "the job board is for members of the organization",
    );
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

export async function myOrgIds(
  userId: ObjectId,
): Promise<{ id: string; name: string; editor: boolean }[]> {
  const docs = await organizations()
    .find(
      { "members.userId": userId },
      { projection: { name: 1, members: { $elemMatch: { userId } } } },
    )
    .toArray();
  return docs.map((org) => ({
    id: org._id,
    name: org.name,
    editor: org.members?.[0]?.editor === true,
  }));
}

export function canReview(
  doc: DbContract,
  userId: ObjectId,
  isEditor: boolean,
): boolean {
  return isEditor || doc.receiver.id.equals(userId);
}

export async function contractFor(id: string, userId: ObjectId) {
  const doc = await contracts().findOne({ id });
  if (!doc) throw new ContractError("notFound", 404, "no such contract");
  const access = await orgAccess(doc.orgId, userId);
  return { doc, ...access };
}

// ─── Saisie ──────────────────────────────────────────────────────────────────

export function invalid(detail: string): never {
  throw new ContractError("invalid", 400, detail);
}

export function optionalNumber(
  value: unknown,
  field: string,
  { min, max, integer }: { min: number; max: number; integer?: boolean },
): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = typeof value === "string" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number))
    invalid(`${field} must be a number`);
  if (integer && !Number.isInteger(number))
    invalid(`${field} must be a whole number`);
  if (number < min || number > max)
    invalid(`${field} must be between ${min} and ${max}`);
  return number;
}

export function optionalText(
  value: unknown,
  field: string,
  max: number,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") invalid(`${field} must be text`);
  const text = value.trim();
  if (text.length > max) invalid(`${field} is longer than ${max} characters`);
  return text || undefined;
}

// ─── Engagements ─────────────────────────────────────────────────────────────

export function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: number }).code === 11000
  );
}
