import "server-only";

import { ObjectId } from "bson";
import type { ClientSession } from "mongodb";
import { randomUUID } from "node:crypto";
import db from "@/lib/db";
import type { ShopItemDbModel } from "@/lib/shop-items";
import { consumeStock, syncLinkedListings } from "@/lib/shop-stock";
import { lockLots } from "@/lib/lot-reservations";
import { inTransaction } from "@/lib/transaction";

/**
 * Le cycle d'une commande :
 * Demandée (PENDING) → Devis envoyé (QUOTED, sur mesure ou lieu à convenir)
 * → Confirmée (CONFIRMED, la quantité est réservée) → Prête (READY)
 * → Remise (DELIVERED, le stock baisse).
 * L'acheteur peut annuler (CANCELLED) tant que rien n'est prêt ; le vendeur
 * peut refuser (REFUSED) tant que rien n'est remis, et l'acheteur aussi
 * quand il décline un devis.
 *
 * ACCEPTED est l'état « devis accepté » des commandes passées avant ce cycle :
 * il se lit comme une commande confirmée sans réservation.
 */
export type OrderStatus =
  | "PENDING"
  | "QUOTED"
  | "CONFIRMED"
  | "ACCEPTED"
  | "READY"
  | "DELIVERED"
  | "REFUSED"
  | "CANCELLED";

export type OrderKind = "DIRECT" | "CUSTOM";
export type OrderRole = "buyer" | "seller";

export type OrderLine = {
  listingId: string;
  name: string;
  quantity: number;
  unitPrice: number;
};

export type OrderPickup = {
  /** Le lieu de l'annonce, ou celui que l'acheteur propose. */
  name: string;
  system?: string;
  locationId?: string;
  /** Vrai quand l'acheteur a proposé un autre lieu que celui de l'annonce. */
  proposed?: boolean;
};

/** Un message, un devis ou un changement d'état, dans l'ordre du fil. */
export type OrderEntry = {
  id: string;
  at: string;
  role: OrderRole;
  authorName: string;
  kind: "message" | "quote" | "status" | "meeting";
  body?: string;
  quote?: number;
  status?: OrderStatus;
  /** Le rendez-vous tel que le magasin vient de le fixer ; vide s'il l'a retiré. */
  meeting?: OrderMeeting;
};

/**
 * Le rendez-vous de remise, fixé par le magasin : l'heure (ISO, affichée dans
 * le fuseau de chacun) et la précision du lieu (« hangar 03 »).
 */
export type OrderMeeting = {
  at?: string;
  spot?: string;
};

export type ShopOrderDbModel = {
  _id: ObjectId;
  id: string;
  /** Le numéro court à citer en jeu ; absent sur les commandes d'avant. */
  number?: number;
  meeting?: OrderMeeting;
  shopId: string;
  userId: ObjectId;
  userName: string;
  /** Absent sur les anciennes commandes, toutes sur mesure. */
  kind?: OrderKind;
  /** Premier message, ou résumé de l'achat direct, pour les listes. */
  message: string;
  status: OrderStatus;
  lines?: OrderLine[];
  pickup?: OrderPickup;
  /** Le montant convenu : prix des lignes, puis dernier devis. */
  total?: number;
  /** Vrai tant que la quantité des lignes est réservée sur le stock. */
  reserved?: boolean;
  timeline?: OrderEntry[];
  /** Le panier validé qui a créé la commande, avec une par magasin. */
  checkoutId?: string;
  // Champs des anciennes commandes, lus pour reconstruire leur fil.
  response?: string;
  quote?: number;
  userComment?: string;
  createdAt: string;
  updatedAt: string;
};

export type ShopOrder = {
  id: string;
  number?: number;
  meeting?: OrderMeeting;
  shopId: string;
  userId: string;
  userName: string;
  kind: OrderKind;
  message: string;
  status: OrderStatus;
  lines: OrderLine[];
  pickup?: OrderPickup;
  total?: number;
  timeline: OrderEntry[];
  checkoutId?: string;
  createdAt: string;
  updatedAt: string;
};

/** Le fil d'une ancienne commande, reconstruit depuis ses champs. */
function legacyTimeline(doc: ShopOrderDbModel): OrderEntry[] {
  const entries: OrderEntry[] = [
    {
      id: `${doc.id}-message`,
      at: doc.createdAt,
      role: "buyer",
      authorName: doc.userName,
      kind: "message",
      body: doc.message,
    },
  ];
  if (doc.response || doc.quote !== undefined) {
    entries.push({
      id: `${doc.id}-response`,
      at: doc.updatedAt,
      role: "seller",
      authorName: "",
      kind: doc.quote !== undefined ? "quote" : "message",
      body: doc.response,
      quote: doc.quote,
    });
  }
  if (doc.userComment) {
    entries.push({
      id: `${doc.id}-comment`,
      at: doc.updatedAt,
      role: "buyer",
      authorName: doc.userName,
      kind: "message",
      body: doc.userComment,
    });
  }
  return entries;
}

export function toShopOrder(doc: ShopOrderDbModel): ShopOrder {
  return {
    id: doc.id,
    number: doc.number,
    meeting: doc.meeting,
    shopId: doc.shopId,
    userId: doc.userId.toString(),
    userName: doc.userName,
    kind: doc.kind ?? "CUSTOM",
    message: doc.message,
    status: doc.status,
    lines: doc.lines ?? [],
    pickup: doc.pickup,
    total: doc.total ?? doc.quote,
    timeline: doc.timeline ?? legacyTimeline(doc),
    checkoutId: doc.checkoutId,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function orders() {
  return db.db().collection<ShopOrderDbModel>("shopOrders");
}

/** Les numéros commencent à 1001, pour rester courts sans paraître vides. */
const FIRST_ORDER_NUMBER = 1001;

/** Le prochain numéro de commande, unique et croissant. */
async function nextOrderNumber(): Promise<number> {
  const counter = await db
    .db()
    .collection<{ _id: string; seq: number }>("counters")
    .findOneAndUpdate(
      { _id: "shopOrders" },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: "after" },
    );
  return FIRST_ORDER_NUMBER - 1 + (counter?.seq ?? 1);
}

/** Ce qu'on cite d'une commande : son numéro, ou un bout de son identifiant. */
export function orderReference(order: { id: string; number?: number }) {
  return order.number !== undefined
    ? String(order.number)
    : order.id.slice(0, 6).toUpperCase();
}

function listings() {
  return db.db().collection<ShopItemDbModel>("shopItems");
}

function entry(
  role: OrderRole,
  authorName: string,
  fields: Omit<OrderEntry, "id" | "at" | "role" | "authorName">,
): OrderEntry {
  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    role,
    authorName,
    ...fields,
  };
}

/** Une demande sur mesure : un message libre, le magasin répond par un devis. */
export async function placeOrder(
  shopId: string,
  userId: ObjectId,
  userName: string,
  message: string,
): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();

  const number = await nextOrderNumber();
  await orders().insertOne({
    _id: new ObjectId(),
    id,
    number,
    shopId,
    userId,
    userName,
    kind: "CUSTOM",
    message,
    status: "PENDING",
    timeline: [entry("buyer", userName, { kind: "message", body: message })],
    createdAt: now,
    updatedAt: now,
  });

  return id;
}

export type DirectOrderError =
  | "LISTING_NOT_FOUND"
  | "NOT_FOR_SALE"
  | "OWN_SHOP"
  | "INVALID_QUANTITY"
  | "NOT_ENOUGH_STOCK"
  | "PRICE_CHANGED";

/**
 * Un achat direct : une annonce depuis sa fiche, ou les annonces d'un même
 * magasin depuis le panier. Rien n'est réservé avant que le magasin confirme.
 */
export async function placeDirectOrder({
  shopId,
  lines,
  pickup,
  note,
  userId,
  userName,
  checkoutId,
  session,
}: {
  shopId: string;
  lines: OrderLine[];
  pickup: OrderPickup;
  note?: string;
  userId: ObjectId;
  userName: string;
  /** Le panier validé dont la commande fait partie. */
  checkoutId?: string;
  /** La transaction du panier, dont toutes les commandes partent ensemble. */
  session?: ClientSession;
}): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();

  const timeline = [
    entry("buyer", userName, {
      kind: "status",
      status: "PENDING",
    }),
  ];
  if (note)
    timeline.push(entry("buyer", userName, { kind: "message", body: note }));

  // Le numéro se prend hors transaction : un panier annulé en laisse un trou,
  // mais deux paniers ne s'attendent pas sur le compteur.
  const number = await nextOrderNumber();
  await orders().insertOne({
    _id: new ObjectId(),
    id,
    number,
    shopId,
    userId,
    userName,
    kind: "DIRECT",
    message: lines.map((line) => `${line.quantity} × ${line.name}`).join(", "),
    status: "PENDING",
    lines,
    pickup,
    total: lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
    timeline,
    ...(checkoutId && { checkoutId }),
    createdAt: now,
    updatedAt: now,
  }, { session });

  return id;
}

/** Les commandes nées d'un même panier validé, dans l'ordre du panier. */
export async function getOrdersOfCheckout(
  userId: ObjectId,
  checkoutId: string,
): Promise<ShopOrder[]> {
  const docs = await orders()
    .find({ userId, checkoutId })
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  return docs.map(toShopOrder);
}

export async function getOrderById(orderId: string): Promise<ShopOrder | null> {
  const doc = await orders().findOne({ id: orderId });
  return doc ? toShopOrder(doc) : null;
}

export async function getOrdersForShop(
  shopId: string,
  { offset, limit }: { offset: number; limit: number },
): Promise<ShopOrder[]> {
  const docs = await orders()
    .find({ shopId })
    .sort({ createdAt: -1 })
    .skip(offset)
    .limit(limit)
    .toArray();
  return docs.map(toShopOrder);
}

export async function countOrdersForShop(shopId: string): Promise<number> {
  return orders().countDocuments({ shopId });
}

export async function getOrdersForUser(
  userId: ObjectId,
  {
    offset,
    limit,
    open,
  }: {
    offset: number;
    limit: number;
    /** Seulement les commandes en cours. */ open?: boolean;
  },
): Promise<ShopOrder[]> {
  const docs = await orders()
    .find({ userId, ...(open && { status: { $in: OPEN_STATUSES } }) })
    .sort({ createdAt: -1 })
    .skip(offset)
    .limit(limit)
    .toArray();
  return docs.map(toShopOrder);
}

/** Les états d'une commande qui n'est pas encore close. */
export const OPEN_STATUSES: OrderStatus[] = [
  "PENDING",
  "QUOTED",
  "CONFIRMED",
  "ACCEPTED",
  "READY",
];

/** Les commandes d'un joueur encore en cours, pour le bouton « Mes commandes ». */
export async function countOpenOrdersForUser(
  userId: ObjectId,
): Promise<number> {
  return orders().countDocuments({ userId, status: { $in: OPEN_STATUSES } });
}

/** Les ventes remises par un magasin, affichées sur ses annonces. */
export async function countDeliveredOrdersForShop(
  shopId: string,
): Promise<number> {
  return orders().countDocuments({ shopId, status: "DELIVERED" });
}

/** Les commandes qui attendent le magasin : à confirmer ou à préparer. */
const SELLER_TODO: OrderStatus[] = ["PENDING", "CONFIRMED", "ACCEPTED"];

/** Ce que la navigation du back-office compte. */
export async function getShopOrderCounts(
  shopId: string,
): Promise<{ toHandle: number; custom: number }> {
  const [toHandle, custom] = await Promise.all([
    orders().countDocuments({ shopId, status: { $in: SELLER_TODO } }),
    orders().countDocuments({
      shopId,
      kind: { $ne: "DIRECT" },
      status: { $in: OPEN_STATUSES },
    }),
  ]);
  return { toHandle, custom };
}

/** Les commandes en cours d'un magasin, pour le tableau par étape. */
export async function getOpenOrdersForShop(
  shopId: string,
  { kind }: { kind?: OrderKind } = {},
): Promise<ShopOrder[]> {
  const docs = await orders()
    .find({
      shopId,
      status: { $in: OPEN_STATUSES },
      ...(kind === "DIRECT" && { kind: "DIRECT" }),
      ...(kind === "CUSTOM" && { kind: { $ne: "DIRECT" } }),
    })
    .sort({ updatedAt: 1 })
    .limit(300)
    .toArray();
  return docs.map(toShopOrder);
}

/** Les commandes closes d'un magasin, les plus récentes d'abord. */
export async function getClosedOrdersForShop(
  shopId: string,
  { offset, limit }: { offset: number; limit: number },
): Promise<{ orders: ShopOrder[]; total: number }> {
  const filter = { shopId, status: { $nin: OPEN_STATUSES } };
  const [docs, total] = await Promise.all([
    orders()
      .find(filter)
      .sort({ updatedAt: -1 })
      .skip(offset)
      .limit(limit)
      .toArray(),
    orders().countDocuments(filter),
  ]);
  return { orders: docs.map(toShopOrder), total };
}

type MonthStats = { delivered: number; revenue: number };

/**
 * Les remises du mois en cours, et celles du mois précédent à la même date
 * pour comparer à jour égal : leur nombre et ce qu'elles ont rapporté.
 */
export async function getShopMonthStats(
  shopId: string,
): Promise<MonthStats & { previous: MonthStats }> {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const previousStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
  );
  // Le même jour du mois précédent, borné à sa fin (31 → 30, 28…).
  const previousEnd = new Date(
    Math.min(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth() - 1,
        now.getUTCDate(),
        now.getUTCHours(),
        now.getUTCMinutes(),
      ),
      start.getTime(),
    ),
  );
  const rows = await orders()
    .aggregate<MonthStats & { _id: "current" | "previous" }>([
      {
        $match: {
          shopId,
          status: "DELIVERED",
          updatedAt: { $gte: previousStart.toISOString() },
        },
      },
      {
        $project: {
          total: { $ifNull: ["$total", 0] },
          period: {
            $cond: [
              { $gte: ["$updatedAt", start.toISOString()] },
              "current",
              {
                $cond: [
                  { $lt: ["$updatedAt", previousEnd.toISOString()] },
                  "previous",
                  null,
                ],
              },
            ],
          },
        },
      },
      { $match: { period: { $ne: null } } },
      {
        $group: {
          _id: "$period",
          delivered: { $sum: 1 },
          revenue: { $sum: "$total" },
        },
      },
    ])
    .toArray();
  const pick = (period: "current" | "previous"): MonthStats => {
    const row = rows.find((entry) => entry._id === period);
    return { delivered: row?.delivered ?? 0, revenue: row?.revenue ?? 0 };
  };
  return { ...pick("current"), previous: pick("previous") };
}

/** Une annonce encore engagée dans une commande en cours ne se supprime pas. */
export async function isListingInOpenOrder(
  listingId: string,
): Promise<boolean> {
  return (
    (await orders().countDocuments({
      "lines.listingId": listingId,
      status: { $in: OPEN_STATUSES },
    })) > 0
  );
}

export async function countOrdersForUser(userId: ObjectId): Promise<number> {
  return orders().countDocuments({ userId });
}

/**
 * Le rendez-vous de remise, fixé ou changé par le magasin tant que la
 * commande est en cours. Un champ vide l'efface.
 */
/**
 * Le nom affiché d'un joueur dans une commande. Jamais son e-mail : l'autre
 * partie le lirait dans le fil.
 */
export function orderAuthorName(user: { name?: string | null }): string {
  return user.name?.trim() || "?";
}

/** Un rendez-vous plus d'un jour dans le passé ou à plus de 90 jours est refusé. */
const MEETING_PAST_MS = 24 * 3600 * 1000;
const MEETING_AHEAD_MS = 90 * 24 * 3600 * 1000;

/**
 * L'heure de rendez-vous envoyée par le magasin, en ISO : `undefined` pour
 * l'effacer, `null` si elle est illisible ou hors des bornes.
 */
export function parseMeetingAt(value: unknown): string | undefined | null {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const now = Date.now();
  if (time < now - MEETING_PAST_MS || time > now + MEETING_AHEAD_MS) {
    return null;
  }
  return new Date(time).toISOString();
}

export async function setOrderMeeting(
  orderId: string,
  authorName: string,
  meeting: OrderMeeting,
): Promise<boolean> {
  const doc = await orders().findOne({
    id: orderId,
    status: { $in: OPEN_STATUSES },
  });
  if (!doc) return false;
  const next: OrderMeeting = {
    ...(meeting.at && { at: meeting.at }),
    ...(meeting.spot && { spot: meeting.spot }),
  };
  if (doc.meeting?.at === next.at && doc.meeting?.spot === next.spot) {
    return true;
  }
  // Le fil garde la trace du changement pour l'acheteur. `updatedAt` n'est pas
  // touché : il sert au retard du back-office, qu'un rendez-vous ne règle pas.
  const added = entry("seller", authorName, { kind: "meeting", meeting: next });
  const result = await orders().updateOne(
    { id: orderId, status: { $in: OPEN_STATUSES } },
    {
      ...(next.at || next.spot
        ? { $set: { meeting: next } }
        : { $unset: { meeting: "" } }),
      $push: {
        timeline: {
          $each: doc.timeline ? [added] : [...legacyTimeline(doc), added],
        },
      },
    },
  );
  return result.matchedCount > 0;
}

export async function addOrderMessage(
  orderId: string,
  role: OrderRole,
  authorName: string,
  body: string,
): Promise<void> {
  const doc = await orders().findOne({ id: orderId });
  if (!doc) return;
  const added = entry(role, authorName, { kind: "message", body });
  await orders().updateOne(
    { id: orderId },
    {
      // Une ancienne commande reçoit son fil reconstruit avant le message.
      $push: {
        timeline: {
          $each: doc.timeline ? [added] : [...legacyTimeline(doc), added],
        },
      },
      $set: { updatedAt: new Date().toISOString() },
    },
  );
}

// ─── Stock ───────────────────────────────────────────────────────────────────

/**
 * Réserve les lignes sur le stock disponible. Une ligne qui ne passe pas rend
 * faux, et l'appelant annule la transaction : tout ou rien.
 */
async function reserveLines(
  lines: OrderLine[],
  session: ClientSession,
): Promise<boolean> {
  const filter = { id: { $in: lines.map((line) => line.listingId) } };
  // Un lot peut être en vente dans plusieurs magasins et promis à des colis :
  // on le verrouille, puis on réserve sur ce qu'il en reste maintenant.
  const linked = await listings()
    .find(filter, { projection: { inventoryItemId: 1 }, session })
    .toArray();
  await lockLots(
    linked.flatMap((listing) => listing.inventoryItemId ?? []),
    session,
  );
  await syncLinkedListings(filter, session);

  for (const line of lines) {
    const result = await listings().updateOne(
      {
        id: line.listingId,
        $expr: {
          $gte: [
            { $subtract: ["$stock", { $ifNull: ["$reserved", 0] }] },
            line.quantity,
          ],
        },
      },
      { $inc: { reserved: line.quantity } },
      { session },
    );
    if (result.modifiedCount === 0) return false;
  }
  return true;
}

async function releaseLines(
  lines: OrderLine[],
  session: ClientSession,
): Promise<void> {
  for (const line of lines) {
    await listings().updateOne(
      { id: line.listingId },
      { $inc: { reserved: -line.quantity } },
      { session },
    );
  }
}

// ─── Transitions ─────────────────────────────────────────────────────────────

export type OrderAction =
  | "confirm"
  | "quote"
  | "accept"
  | "decline"
  | "refuse"
  | "cancel"
  | "ready"
  | "deliver";

/** Qui peut faire quoi, et depuis quels états. */
export const ORDER_ACTIONS: Record<
  OrderAction,
  { role: OrderRole; from: OrderStatus[]; to: OrderStatus }
> = {
  confirm: { role: "seller", from: ["PENDING"], to: "CONFIRMED" },
  quote: { role: "seller", from: ["PENDING", "QUOTED"], to: "QUOTED" },
  accept: { role: "buyer", from: ["QUOTED"], to: "CONFIRMED" },
  decline: { role: "buyer", from: ["QUOTED"], to: "REFUSED" },
  refuse: {
    role: "seller",
    from: ["PENDING", "QUOTED", "CONFIRMED", "ACCEPTED", "READY"],
    to: "REFUSED",
  },
  cancel: {
    role: "buyer",
    from: ["PENDING", "QUOTED", "CONFIRMED", "ACCEPTED"],
    to: "CANCELLED",
  },
  ready: { role: "seller", from: ["CONFIRMED", "ACCEPTED"], to: "READY" },
  deliver: {
    role: "seller",
    from: ["CONFIRMED", "ACCEPTED", "READY"],
    to: "DELIVERED",
  },
};

/** Les actions offertes à un rôle sur une commande dans cet état. */
export function availableActions(
  order: Pick<ShopOrder, "status" | "kind">,
  role: OrderRole,
): OrderAction[] {
  return (Object.keys(ORDER_ACTIONS) as OrderAction[]).filter((action) => {
    const rule = ORDER_ACTIONS[action];
    if (rule.role !== role || !rule.from.includes(order.status)) return false;
    // Une demande sur mesure n'a pas de prix : elle passe par un devis.
    if (action === "confirm" && order.kind !== "DIRECT") return false;
    return true;
  });
}

export type TransitionError =
  "NOT_ALLOWED" | "NOT_ENOUGH_STOCK" | "INVALID_QUOTE";

/** Annule la transaction en cours et rend l'erreur à l'appelant. */
class TransitionFailure extends Error {
  constructor(readonly code: TransitionError) {
    super(code);
  }
}

/**
 * Fait passer une commande à l'état suivant, avec la réservation, la
 * libération ou la sortie de stock qui va avec : tout, ou rien. Si les deux
 * parties agissent en même temps, la seconde repart de l'état laissé par la
 * première, et n'est refusée que si son action n'y a plus de sens.
 */
export async function transitionOrder(
  orderId: string,
  action: OrderAction,
  {
    role,
    authorName,
    message,
    quote,
  }: {
    role: OrderRole;
    authorName: string;
    message?: string;
    quote?: number;
  },
): Promise<{ error?: TransitionError }> {
  if (action === "quote" && !(quote !== undefined && quote >= 0)) {
    return { error: "INVALID_QUOTE" };
  }
  try {
    await inTransaction((session) =>
      applyTransition(
        orderId,
        action,
        { role, authorName, message, quote },
        session,
      ),
    );
    return {};
  } catch (error) {
    if (error instanceof TransitionFailure) return { error: error.code };
    throw error;
  }
}

async function applyTransition(
  orderId: string,
  action: OrderAction,
  {
    role,
    authorName,
    message,
    quote,
  }: {
    role: OrderRole;
    authorName: string;
    message?: string;
    quote?: number;
  },
  session: ClientSession,
): Promise<void> {
  const rule = ORDER_ACTIONS[action];
  const doc = await orders().findOne({ id: orderId }, { session });
  if (!doc) throw new TransitionFailure("NOT_ALLOWED");
  const order = toShopOrder(doc);
  if (!availableActions(order, role).includes(action)) {
    throw new TransitionFailure("NOT_ALLOWED");
  }

  // La confirmation réserve le stock d'un achat direct.
  const reserving = rule.to === "CONFIRMED" && order.lines.length > 0;
  if (reserving && !(await reserveLines(order.lines, session))) {
    throw new TransitionFailure("NOT_ENOUGH_STOCK");
  }

  const added: OrderEntry[] = [];
  if (action === "quote") {
    added.push(
      entry(role, authorName, { kind: "quote", quote, body: message }),
    );
  } else {
    added.push(entry(role, authorName, { kind: "status", status: rule.to }));
    if (message)
      added.push(entry(role, authorName, { kind: "message", body: message }));
  }

  const set: Partial<ShopOrderDbModel> = {
    status: rule.to,
    updatedAt: new Date().toISOString(),
  };
  if (action === "quote") set.total = quote;
  if (reserving) set.reserved = true;
  if (
    rule.to === "REFUSED" ||
    rule.to === "CANCELLED" ||
    rule.to === "DELIVERED"
  ) {
    set.reserved = false;
  }

  const update = {
    $set: set,
    // Une ancienne commande reçoit son fil reconstruit avant le nouvel élément.
    $push: {
      timeline: { $each: doc.timeline ? added : [...order.timeline, ...added] },
    },
  };
  await orders().updateOne({ _id: doc._id }, update, { session });

  if (doc.reserved && (rule.to === "REFUSED" || rule.to === "CANCELLED")) {
    await releaseLines(order.lines, session);
  }
  if (rule.to === "DELIVERED" && doc.reserved) {
    await consumeStock(order.lines, { orderId, byName: authorName }, session);
  }
}
