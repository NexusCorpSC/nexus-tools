/**
 * Le Job Board d'une organisation : ses éditeurs publient des contrats que
 * les membres prennent et remplissent. Une collecte (« 10 SCU de Fer 800+ »),
 * une mission du jeu (« Tech Smugglers »), une patrouille découpée en
 * créneaux, ou une tâche libre ; prise par un seul joueur ou remplie à
 * plusieurs.
 *
 * Le cycle : un membre s'engage (une promesse, qui ne bloque rien), déclare
 * ce qu'il a livré, et le réceptionnaire du contrat (ou un éditeur) valide,
 * en tout ou en partie, ou refuse. Seul le validé remplit le contrat, donne
 * des points de mérite et, s'il y en a une, une paie.
 *
 * Rien ici ne touche la base : le site, l'app (par l'API) et le serveur MCP
 * partagent ces formes et ces limites. L'accès aux données est dans
 * `lib/job-board.ts`.
 */

export const CONTRACT_KINDS = ["collect", "mission", "patrol", "task"] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];

export function isContractKind(value: unknown): value is ContractKind {
  return (CONTRACT_KINDS as readonly unknown[]).includes(value);
}

/** Pris par un seul joueur, ou rempli à plusieurs. */
export const CONTRACT_MODES = ["solo", "team"] as const;
export type ContractMode = (typeof CONTRACT_MODES)[number];

export function isContractMode(value: unknown): value is ContractMode {
  return (CONTRACT_MODES as readonly unknown[]).includes(value);
}

/** Les unités d'une collecte, comme les lots de l'inventaire ; absente : des unités. */
export const CONTRACT_UNITS = ["SCU", "cSCU"] as const;
export type ContractUnit = (typeof CONTRACT_UNITS)[number];

export function isContractUnit(value: unknown): value is ContractUnit {
  return (CONTRACT_UNITS as readonly unknown[]).includes(value);
}

/**
 * Ouvert, pris (un contrat individuel engagé), rempli (le validé atteint
 * l'objectif), expiré (échéance passée) ou clos par un éditeur.
 */
export type ContractStatus = "OPEN" | "TAKEN" | "FILLED" | "EXPIRED" | "CLOSED";

/** Une promesse sans livraison se libère au bout de ces jours ; 0 : jamais. */
export const RELEASE_AFTER_DAYS = [3, 7, 0] as const;
export const DEFAULT_RELEASE_AFTER_DAYS = 7;

/** Un contrat récurrent repart à zéro tous les jours, chaque semaine ou toutes les deux. */
export const RECURRENCE_DAYS = [1, 7, 14] as const;
export type RecurrenceDays = (typeof RECURRENCE_DAYS)[number];

/** Comment la marchandise a été remise. Le colis Nexus n'est qu'un moyen de remise. */
export const DELIVERY_HOWS = ["deposit", "hand", "parcel", "other"] as const;
export type DeliveryHow = (typeof DELIVERY_HOWS)[number];

export function isDeliveryHow(value: unknown): value is DeliveryHow {
  return (DELIVERY_HOWS as readonly unknown[]).includes(value);
}

/** Une livraison déclarée attend le validateur, qui la valide (en partie) ou la refuse. */
export type DeliveryStatus = "PENDING" | "VALIDATED" | "REFUSED" | "WITHDRAWN";

/**
 * Un engagement : en cours, libéré (sans livraison au-delà du délai, ou à la
 * fin d'un cycle), quitté par le joueur.
 */
export type PartStatus = "ACTIVE" | "RELEASED" | "LEFT";

/** La paie promise : aucune, par unité validée, une enveloppe partagée, ou un texte libre. */
export type ContractReward =
  | { kind: "none" }
  | { kind: "perUnit"; amount: number }
  | { kind: "pool"; amount: number }
  | { kind: "text"; text: string };

export const MAX_CONTRACT_TITLE = 120;
export const MAX_CONTRACT_NOTE = 2000;
export const MAX_DELIVERY_NOTE = 500;
export const MAX_REFUSAL_REASON = 300;
export const MAX_CONTRACT_TARGET = 1_000_000;
export const MAX_REWARD = 1_000_000_000;
export const MAX_MERIT_PER_UNIT = 1000;
export const MAX_SLOTS = 50;
/** Contrats ouverts qu'une orga peut avoir à la fois. */
export const MAX_OPEN_CONTRACTS = 100;
/** Déclarations qu'un joueur peut faire en 24 heures. */
export const MAX_DELIVERIES_PER_DAY = 60;
/** Au-delà de cette distance du lieu, un relevé ne compte pas comme « sur place ». */
export const PATROL_NEAR_KM = 5;

/** Le mérite donné par défaut pour une unité validée, selon le genre. */
export const DEFAULT_MERIT_PER_UNIT: Record<ContractKind, number> = {
  collect: 1,
  mission: 10,
  patrol: 10,
  task: 10,
};

export type ContractSlot = {
  id: string;
  start: string;
  end: string;
  takenBy?: { id: string; name: string };
};

export type ContractActor = { id: string; name: string; avatar?: string };

/** Ce que mon inventaire peut fournir à une collecte. */
export type ContractSupply = {
  quantity: number;
  quality?: number;
  locationName?: string;
};

/** Ma part d'un contrat : ce que j'ai promis, livré, fait valider. */
export type MyContractPart = {
  /** Un engagement en cours (sinon, seulement des livraisons d'avant). */
  engaged: boolean;
  promised: number;
  pending: number;
  validated: number;
  slotIds: string[];
};

/** Un contrat tel que le tableau, la fiche, l'app et le MCP le lisent. */
export type OrgContract = {
  id: string;
  orgId: string;
  orgName: string;
  kind: ContractKind;
  mode: ContractMode;
  title: string;
  note?: string;
  /** Collecte : la fiche du catalogue, le nom, l'unité et la qualité minimale. */
  itemSlug?: string;
  name?: string;
  unit?: ContractUnit;
  minQuality?: number;
  /** Mission : la fiche Nexus, ses identifiants en jeu et son titre. */
  mission?: { id: string; title: string; gameIds: string[] };
  /** Patrouille : le lieu, et les créneaux. */
  place?: { slug: string; name: string };
  slots?: ContractSlot[];
  /** Combien en tout : quantité, missions, créneaux ou fois. */
  target: number;
  perPlayerCap?: number;
  maxParticipants?: number;
  releaseAfterDays: number;
  receiver: ContractActor;
  reward: ContractReward;
  meritPerUnit: number;
  recurrence?: { periodDays: RecurrenceDays; nextAt: string; carryOver: boolean };
  cycle: number;
  dueAt?: string;
  priority: boolean;
  status: ContractStatus;
  validated: number;
  pending: number;
  /** Promis par les engagements en cours, au-delà de ce qu'ils ont fait valider. */
  promised: number;
  remaining: number;
  participants: number;
  createdBy: ContractActor;
  createdAt: string;
  updatedAt: string;
  myPart?: MyContractPart;
  /** Je peux le modifier ou le clore (éditeur). */
  canManage: boolean;
  /** Je peux valider ses livraisons (réceptionnaire ou éditeur). */
  canReview: boolean;
  supply?: ContractSupply;
};

export type ContractPart = {
  id: string;
  user: ContractActor;
  promised: number;
  validated: number;
  pending: number;
  slotIds: string[];
  status: PartStatus;
  createdAt: string;
  lastActivityAt: string;
};

export type DeliveryProof = {
  /** Lue dans le journal du jeu par l'app : une aide au validateur, jamais une validation. */
  gameLog?: { missionTitle: string; runId?: string; at: string };
  /** Les relevés NPS pris pendant le créneau, et le plus proche du lieu. */
  patrol?: { start: string; end: string; fixes: number; nearKm?: number; nearFixes?: number };
};

export type ContractDelivery = {
  id: string;
  contractId: string;
  cycle: number;
  user: ContractActor;
  quantity: number;
  quality?: number;
  how: DeliveryHow;
  note?: string;
  inventoryItemId?: string;
  lotName?: string;
  slotId?: string;
  proof?: DeliveryProof;
  /** Une autre livraison de la même mission déclarée peu avant ou après. */
  nearDelivery?: { id: string; userName: string };
  status: DeliveryStatus;
  validatedQuantity?: number;
  reason?: string;
  merit?: number;
  /** En aUEC. */
  reward?: number;
  reviewedBy?: ContractActor;
  reviewedAt?: string;
  paidAt?: string;
  createdAt: string;
};

export type ContractDetail = {
  contract: OrgContract;
  parts: ContractPart[];
  deliveries: ContractDelivery[];
  /** Mes lots qui comptent, pour remplir une déclaration. */
  lots: { id: string; name: string; quantity: number; quality?: number; locationName?: string }[];
};

/** Une ligne de la file « À valider » : la livraison et son contrat. */
export type ReviewItem = {
  delivery: ContractDelivery;
  contract: Pick<OrgContract, "id" | "title" | "kind" | "unit" | "target" | "validated" | "reward" | "meritPerUnit">;
};

export type MeritRow = {
  user: ContractActor;
  merit: number;
  deliveries: number;
  /** En aUEC, validé dans le mois. */
  reward: number;
  unpaid: number;
};

export type JobBoardTab = "board" | "mine" | "review" | "done";
export const JOB_BOARD_TABS: JobBoardTab[] = ["board", "mine", "review", "done"];

export type JobBoardSummary = {
  org: { id: string; name: string };
  isEditor: boolean;
  members: ContractActor[];
  contracts: OrgContract[];
  /** Livraisons qui attendent le lecteur. */
  toReview: number;
};

export type ContractNoticeType =
  | "contract"
  | "delivery"
  | "validated"
  | "refused"
  | "released"
  | "filled"
  | "paid";

export type ContractNotice = {
  id: string;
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
  at: string;
  seen: boolean;
  path: string;
};

/** Un contrat ouvert de mes orgas, tel que l'app le rapproche du journal et de l'inventaire. */
export type AppOpenContract = Pick<
  OrgContract,
  | "id"
  | "orgId"
  | "orgName"
  | "kind"
  | "mode"
  | "title"
  | "name"
  | "unit"
  | "minQuality"
  | "mission"
  | "place"
  | "slots"
  | "target"
  | "validated"
  | "remaining"
  | "status"
  | "myPart"
  | "dueAt"
>;

export type AppJobBoardSummary = {
  /** Les contrats où je suis engagé, ou que j'ai à valider. */
  mine: OrgContract[];
  /** Les contrats ouverts de mes orgas. */
  open: AppOpenContract[];
  toReview: number;
  /** Mes orgas : où j'ai un Job Board, si j'y publie, et ce que j'y ai à valider. */
  orgs: { id: string; name: string; isEditor: boolean; toReview: number }[];
  events: ContractNotice[];
  unseen: number;
  now: string;
};

export type ContractErrorCode =
  | "invalid"
  | "notFound"
  | "notMember"
  | "notEditor"
  | "notReviewer"
  | "closed"
  | "taken"
  | "full"
  | "slotTaken"
  | "cap"
  | "notYours"
  | "alreadyReviewed"
  | "missionCounted"
  | "tooMany";

export function contractPath(orgId: string, id: string, deliveryId?: string): string {
  return `/orgs/${orgId}/job-board/${id}${deliveryId ? `#livraison-${deliveryId}` : ""}`;
}

export function jobBoardPath(orgId: string): string {
  return `/orgs/${orgId}/job-board`;
}

/** « 10 SCU », « 3 » : une quantité dans l'unité du contrat. */
export function contractQuantityLabel(quantity: number, unit?: string): string {
  const shown = Number.isInteger(quantity)
    ? String(quantity)
    : String(Math.round(quantity * 100) / 100);
  return unit ? `${shown} ${unit}` : shown;
}

/** La paie d'une quantité validée, en aUEC, ou rien. */
export function rewardFor(
  reward: ContractReward,
  quantity: number,
  target: number,
): number | undefined {
  if (reward.kind === "perUnit") return Math.round(reward.amount * quantity);
  if (reward.kind === "pool" && target > 0) {
    return Math.round((reward.amount * quantity) / target);
  }
  return undefined;
}

/** Le mois d'une date, « 2026-12 », pour le classement. */
export function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}
