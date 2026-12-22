import { ObjectId, type Document, type Filter } from "mongodb";
import { del, list } from "@vercel/blob";
import db from "@/lib/db";
import { OPEN_STATUSES } from "@/lib/shop-orders";
import { leaveAllSquads } from "@/lib/squads";
import { inTransaction } from "@/lib/transaction";

/**
 * Les données d'un compte : l'export (portabilité) et la suppression.
 *
 * Trois sorts possibles, déclarés ci-dessous :
 *
 * - `PRIVATE` : ce qui n'appartient qu'au joueur. Exporté, puis effacé.
 * - `SHARED` : ce qui fait aussi l'histoire d'un autre (une commande livrée)
 *   ou du site (une contribution publiée). Exporté, puis gardé sans son nom.
 * - les cas à part, traités dans `deleteAccount` : magasins, organisations,
 *   escouades, colis en route, demandes en cours.
 *
 * Une nouvelle collection qui porte l'identifiant d'un joueur doit être
 * ajoutée ici. Les identifiants sont tantôt du texte, tantôt des ObjectId :
 * toutes les recherches essaient les deux.
 */
const PRIVATE: Record<string, string[]> = {
  notes: ["userId"],
  carts: ["userId"],
  inventoryItems: ["userId"],
  locations: ["userId"],
  refiningJobs: ["userId"],
  markers: ["ownerId"],
  markerCollections: ["ownerId"],
  // Les lieux privés ; un lieu public n'a pas de `privacy`.
  gameLocations: ["privacy.ownerId"],
  presences: ["userId"],
  plannedSessions: ["userId"],
  positionSharing: ["userId"],
  playerPositions: ["userId"],
  friendCodes: ["userId"],
  friendships: ["users"],
  joinRequests: ["userId"],
  timelineProgress: ["userId"],
  placePlanDrafts: ["userId"],
  chatConversations: ["userId"],
  requestNotices: ["userId"],
  contractNotices: ["userId"],
  pointEvents: ["userId"],
  shares: ["userId", "invitedBy"],
  shareLinks: ["createdBy"],
  oauthConsents: ["userId"],
  "user-blueprints": ["userId"],
};

/** Effacé aussi, mais sans rien à exporter : jetons et compteurs. */
const TECHNICAL: Record<string, string[]> = {
  friendCodeAttempts: ["userId"],
  parcelCodeAttempts: ["userId"],
  uploadGrants: ["userId"],
  oauthAccessTokens: ["userId"],
  oauthRefreshTokens: ["userId"],
  passkeys: ["userId"],
  accounts: ["userId"],
  sessions: ["userId"],
};

/** `author` : ce qu'il a écrit, exporté. `mention` : là où son nom figure aussi. */
const SHARED: Record<string, { author: string[]; mention?: string[] }> = {
  shopOrders: { author: ["userId"] },
  parcels: { author: ["senderId"], mention: ["recipientId"] },
  playerRequests: { author: ["userId"] },
  requestOffers: { author: ["userId"], mention: ["requesterId"] },
  contributions: { author: ["userId"], mention: ["review.by", "revert.by"] },
  placeMedia: { author: ["userId"] },
  timelineBugs: { author: ["userId"] },
  orgEvents: {
    author: ["createdBy.userId"],
    mention: ["registrations.userId"],
  },
  orgContracts: {
    author: ["createdBy.id"],
    mention: ["receiver.id", "slots.takenBy.id"],
  },
  contractParts: { author: ["userId"] },
  contractDeliveries: { author: ["userId"], mention: ["reviewer.id"] },
  planStrokes: { author: ["authorId"] },
  // Jamais exportés : ils portent aussi les signalements des autres.
  reports: { author: [], mention: ["entries.userId", "resolution.by"] },
  moderationLog: { author: [], mention: ["by"] },
};

/** Le nom laissé dans ce qui reste. */
export const DELETED_NAME = "Joueur supprimé";

const collection = (name: string) => db.db().collection(name);

function idsOf(userId: string): (string | ObjectId)[] {
  return [userId, new ObjectId(userId)];
}

function matching(fields: string[], ids: (string | ObjectId)[]): Filter<Document> {
  return { $or: fields.map((field) => ({ [field]: { $in: ids } })) };
}

// ─── Export ─────────────────────────────────────────────────────────────────

/**
 * Les champs de la fiche joueur qui ne regardent que le fonctionnement du
 * site, et les modérateurs, dont l'identité n'est pas une donnée du joueur.
 */
const USER_HIDDEN = {
  _id: 0,
  role: 0,
  permissions: 0,
  "chat.grantedBy": 0,
  "contrib.warnings.by": 0,
};

/** Ce qui le concerne dans un document qui n'est pas à lui, ou pas à lui seul. */
const PARTIAL: Record<string, { fields: string[]; keep: string[] }> = {
  // Sans les secrets : de quoi savoir d'où il s'est connecté, et avec quoi.
  sessions: {
    fields: ["userId"],
    keep: ["createdAt", "expiresAt", "ipAddress", "userAgent"],
  },
  accounts: { fields: ["userId"], keep: ["providerId", "accountId", "createdAt"] },
  passkeys: { fields: ["userId"], keep: ["name", "deviceType", "createdAt"] },
  chatUsage: { fields: ["userId"], keep: [] },
};

/** Tout ce que le site garde du joueur, sans les secrets de connexion. */
export async function exportAccount(userId: string) {
  const ids = idsOf(userId);
  const isHim = (id: unknown) => id != null && String(id) === userId;
  const sources: [string, string[]][] = [
    ...Object.entries(PRIVATE),
    ...Object.entries(SHARED)
      .filter(([, { author }]) => author.length > 0)
      .map(([name, { author }]): [string, string[]] => [name, author]),
    ["shops", ["ownerId", "sellers"]],
  ];
  const partial = Object.entries(PARTIAL);

  const [account, organizations, received, joined, taken, details, found] =
    await Promise.all([
      collection("users").findOne(
        { _id: new ObjectId(userId) },
        { projection: USER_HIDDEN },
      ),
      collection("organizations")
        .find(
          { "members.userId": { $in: ids } },
          { projection: { _id: 1, name: 1, tag: 1 } },
        )
        .toArray(),
      collection("parcels").find({ recipientId: { $in: ids } }).toArray(),
      collection("orgEvents")
        .find(
          { "registrations.userId": { $in: ids } },
          { projection: { title: 1, startsAt: 1, registrations: 1 } },
        )
        .toArray(),
      collection("orgContracts")
        .find(
          { "slots.takenBy.id": { $in: ids } },
          { projection: { title: 1, slots: 1 } },
        )
        .toArray(),
      Promise.all(
        partial.map(([name, { fields, keep }]) =>
          collection(name)
            .find(matching(fields, ids), {
              projection: Object.fromEntries(keep.map((field) => [field, 1])),
            })
            .toArray(),
        ),
      ),
      Promise.all(
        sources.map(([name, fields]) =>
          collection(name)
            .find(matching(fields, ids), {
              projection: { review: 0, revert: 0 },
            })
            .toArray(),
        ),
      ),
    ]);

  // D'un évènement ou d'un contrat, seulement ses inscriptions et ses créneaux.
  const own = (document: Document): Document => ({
    ...document,
    ...(document.registrations && {
      registrations: document.registrations.filter((one: Document) =>
        isHim(one.userId),
      ),
    }),
    ...(document.slots && {
      slots: document.slots.map(({ takenBy, ...slot }: Document) =>
        isHim(takenBy?.id) ? { ...slot, takenBy } : slot,
      ),
    }),
  });

  return {
    exportedAt: new Date().toISOString(),
    account,
    organizations,
    ...Object.fromEntries(
      sources.map(([name], index) => [name, found[index].map(own)]),
    ),
    ...Object.fromEntries(
      partial.map(([name], index) => [name, details[index]]),
    ),
    parcelsReceived: received,
    eventRegistrations: joined.map(own),
    contractSlots: taken.map(own).map((contract) => ({
      ...contract,
      slots: contract.slots.filter((slot: Document) => slot.takenBy),
    })),
  };
}

// ─── Suppression ────────────────────────────────────────────────────────────

export type DeletionBlocker =
  /** Des commandes en cours, passées ou reçues : l'autre joueur attend. */
  | { kind: "orders"; count: number }
  /** Une organisation dont il est le seul éditeur, avec d'autres membres. */
  | { kind: "organization"; name: string };

type Organization = {
  _id: string;
  name: string;
  members: { userId: ObjectId; editor?: boolean }[];
};
type Shop = {
  _id: ObjectId;
  id: string;
  ownerId?: ObjectId;
  sellers?: ObjectId[];
  logo?: string;
};

/** Ses magasins, et ceux qui n'ont personne d'autre pour les tenir. */
async function shopsOf(ids: (string | ObjectId)[], userId: string) {
  const all = await db
    .db()
    .collection<Shop>("shops")
    .find(matching(["ownerId", "sellers"], ids) as Filter<Shop>)
    .toArray();
  return all.map((shop) => ({
    shop,
    others: (shop.sellers ?? []).filter((id) => String(id) !== userId),
  }));
}

/** Ce qu'il doit régler d'abord ; vide quand le compte peut être supprimé. */
export async function deletionBlockers(
  userId: string,
): Promise<DeletionBlocker[]> {
  const ids = idsOf(userId);
  const shops = await shopsOf(ids, userId);
  const alone = shops
    .filter(({ others }) => others.length === 0)
    .map(({ shop }) => shop.id);

  const [orders, organizations] = await Promise.all([
    collection("shopOrders").countDocuments({
      status: { $in: OPEN_STATUSES },
      $or: [{ userId: { $in: ids } }, { shopId: { $in: alone } }],
    }),
    db
      .db()
      .collection<Organization>("organizations")
      .find({
        members: { $elemMatch: { userId: new ObjectId(userId), editor: true } },
      })
      .toArray(),
  ]);

  return [
    ...(orders > 0 ? [{ kind: "orders" as const, count: orders }] : []),
    ...organizations
      .filter(({ members }) => {
        const others = members.filter((one) => String(one.userId) !== userId);
        return others.length > 0 && !others.some((one) => one.editor);
      })
      .map(({ name }) => ({ kind: "organization" as const, name })),
  ];
}

/**
 * Le même document, le nom du joueur en moins : tout champ de nom voisin de
 * son identifiant (`userId`/`userName`, `by`/`byName`, `{ id, name }`), et
 * tout champ de nom égal au sien (l'auteur d'un message n'y a pas d'identifiant).
 */
export function withoutName<T>(value: T, userId: string, name?: string): T {
  if (Array.isArray(value)) {
    return value.map((entry) => withoutName(entry, userId, name)) as T;
  }
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return value;
  }
  const doc = value as Record<string, unknown>;
  const isHim = (key: string) => key in doc && String(doc[key]) === userId;
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(doc)) {
    const person = /^(.*?)Name$/.exec(key)?.[1];
    const his =
      (person !== undefined &&
        (isHim(person) ||
          isHim(`${person}Id`) ||
          (name !== undefined &&
            /^(user|author|actor|sender|recipient|by)$/.test(person) &&
            field === name))) ||
      // `name` seul est celui du joueur dans `{ userId, name }`, `{ id, name }`.
      (key === "name" && !("_id" in doc) && (isHim("userId") || isHim("id")));
    out[key] =
      his && typeof field === "string"
        ? DELETED_NAME
        : withoutName(field, userId, name);
  }
  return out as T;
}

/**
 * Réécrit les documents trouvés, champ par champ, et seulement si le champ est
 * encore celui qui a été lu : un message arrivé entre-temps n'est pas perdu,
 * le document est relu.
 */
async function rewrite(
  source: string,
  filter: Filter<Document>,
  change: (document: Document) => Document,
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const documents = await collection(source).find(filter).toArray();
    const updates = documents.flatMap((document) => {
      const changed = Object.entries(change(document)).filter(
        ([key, field]) =>
          key !== "_id" &&
          JSON.stringify(field) !== JSON.stringify(document[key]),
      );
      if (changed.length === 0) return [];
      const read = Object.fromEntries(
        changed.map(([key]) => [key, { $eq: document[key] }]),
      );
      return [
        {
          updateOne: {
            filter: { _id: document._id, ...read },
            update: { $set: Object.fromEntries(changed) },
          },
        },
      ];
    });
    if (updates.length === 0) return;
    const { matchedCount } = await collection(source).bulkWrite(updates, {
      ordered: false,
    });
    if (matchedCount === updates.length) return;
  }
  throw new Error(`${source} : trop de changements en même temps`);
}

async function removeNames(userId: string, ids: (string | ObjectId)[], name?: string) {
  for (const [source, { author, mention = [] }] of Object.entries(SHARED)) {
    await rewrite(source, matching([...author, ...mention], ids), (document) =>
      withoutName(document, userId, name),
    );
  }

  // Un fil ne garde que le nom de l'auteur, celui du jour : dans les siens,
  // c'est son rôle qui le désigne, même sous un ancien pseudonyme.
  const mine = { $in: ids };
  for (const [source, field, role] of [
    ["shopOrders", "userId", "buyer"],
    ["requestOffers", "userId", "supplier"],
    ["requestOffers", "requesterId", "requester"],
  ]) {
    await collection(source).updateMany(
      { [field]: mine, "timeline.role": role },
      { $set: { "timeline.$[his].authorName": DELETED_NAME } },
      { arrayFilters: [{ "his.role": role }] },
    );
  }

  // Les mentions sans identifiant : par la déclaration, ou par le nom dans ce
  // qui touche à ses demandes, ses offres et ses contrats.
  const idsIn = (source: string, field: string, filter: Filter<Document>) =>
    collection(source).distinct(field, filter);
  const deliveries = await idsIn("contractDeliveries", "id", { userId: mine });
  await collection("contractDeliveries").updateMany(
    { "nearDelivery.id": { $in: deliveries } },
    { $set: { "nearDelivery.userName": DELETED_NAME } },
  );
  if (!name) return;
  const contracts = [
    ...(await idsIn("orgContracts", "id", { "createdBy.id": mine })),
    ...(await idsIn("contractParts", "contractId", { userId: mine })),
    ...(await idsIn("contractDeliveries", "contractId", {
      $or: [{ userId: mine }, { "reviewer.id": mine }],
    })),
  ];
  await collection("contractNotices").updateMany(
    { actorName: name, contractId: { $in: contracts } },
    { $set: { actorName: DELETED_NAME } },
  );
  const offers = await idsIn("requestOffers", "id", {
    $or: [{ userId: mine }, { requesterId: mine }],
  });
  const requests = await idsIn("playerRequests", "id", { userId: mine });
  await collection("requestNotices").updateMany(
    {
      actorName: name,
      $or: [{ offerId: { $in: offers } }, { requestId: { $in: requests } }],
    },
    { $set: { actorName: DELETED_NAME } },
  );
}

/**
 * Son nom dans la vie d'un magasin, où il n'y a pas d'identifiant : toutes les
 * réponses du magasin s'il le tenait seul, sinon celles à son nom.
 */
async function removeSellerName(shopId: string, alone: boolean, name?: string) {
  if (!alone && !name) return;
  const his = { "his.role": "seller", ...(!alone && { "his.authorName": name }) };
  await collection("shopOrders").updateMany(
    { shopId, "timeline.role": "seller" },
    { $set: { "timeline.$[his].authorName": DELETED_NAME } },
    { arrayFilters: [his] },
  );
  await collection("shopStockMovements").updateMany(
    { shopId, ...(!alone && { byName: name }) },
    { $set: { byName: DELETED_NAME } },
  );
}

/** Quitte ses organisations ; celle où il était seul disparaît avec lui. */
async function leaveOrganizations(userId: string) {
  const organizations = db.db().collection<Organization>("organizations");
  const member = new ObjectId(userId);
  const joined = await organizations
    .find({ "members.userId": member }, { projection: { _id: 1 } })
    .toArray();
  for (const { _id } of joined) {
    // Relue dans la transaction : un autre éditeur a pu partir entre-temps.
    await inTransaction(async (session) => {
      const org = await organizations.findOne({ _id }, { session });
      if (!org) return;
      const others = org.members.filter((one) => String(one.userId) !== userId);
      const his = org.members.find((one) => String(one.userId) === userId);
      if (others.length === 0) {
        await organizations.deleteOne({ _id }, { session });
        for (const source of ["joinRequests", "orgEvents"]) {
          await collection(source).deleteMany({ orgId: _id }, { session });
        }
        return;
      }
      if (his?.editor && !others.some((one) => one.editor)) {
        throw new AccountDeletionBlocked([{ kind: "organization", name: org.name }]);
      }
      await organizations.updateOne(
        { _id },
        { $pull: { members: { userId: member } } },
        { session },
      );
    });
  }
}

/** Ses images publiques : avatar, et logos des magasins qui ferment. */
async function deleteImages(userId: string, logos: string[]) {
  const { blobs } = await list({ prefix: `users/${userId}/` });
  const urls = [
    ...blobs.map((blob) => blob.url),
    ...logos.filter((url) =>
      URL.parse(url)?.hostname.endsWith(".public.blob.vercel-storage.com"),
    ),
  ];
  if (urls.length > 0) await del(urls);
}

export class AccountDeletionBlocked extends Error {
  constructor(readonly blockers: DeletionBlocker[]) {
    super("Le compte ne peut pas encore être supprimé.");
  }
}

/**
 * Supprime le compte. Sans retour.
 *
 * Trop de collections pour une seule transaction : chaque étape peut être
 * refaite sans dommage et le compte part en dernier, donc une panne au milieu
 * se rattrape en relançant.
 */
export async function deleteAccount(userId: string): Promise<void> {
  const blockers = await deletionBlockers(userId);
  if (blockers.length > 0) throw new AccountDeletionBlocked(blockers);

  const ids = idsOf(userId);
  const mine = { $in: ids };
  const now = new Date();
  const user = await collection("users").findOne(
    { _id: new ObjectId(userId) },
    { projection: { name: 1, email: 1 } },
  );

  await leaveOrganizations(userId);
  await leaveAllSquads(userId);

  const shops = await shopsOf(ids, userId);
  await deleteImages(
    userId,
    shops.flatMap(({ shop, others }) =>
      others.length === 0 && shop.logo ? [shop.logo] : [],
    ),
  );
  for (const { shop, others } of shops) {
    await removeSellerName(shop.id, others.length === 0, user?.name);
    if (others.length > 0) {
      await db
        .db()
        .collection<Shop>("shops")
        .updateOne(
          { _id: shop._id },
          {
            $set: {
              sellers: others,
              ...(String(shop.ownerId) === userId && { ownerId: others[0] }),
            },
          },
        );
    } else {
      await collection("shopItems").deleteMany({ shopId: shop.id });
      await collection("shopStockMovements").deleteMany({ shopId: shop.id });
      await collection("shops").deleteOne({ _id: shop._id });
    }
  }

  // Avant d'effacer ses demandes et ses offres, qui disent où chercher.
  await removeNames(userId, ids, user?.name);

  // Ce qui est en cours s'arrête ; ce qui est fini reste, sans son nom.
  await collection("parcels").updateMany(
    { senderId: mine, status: "pending" },
    { $set: { status: "cancelled", cancelledAt: now } },
  );
  const requests = await collection("playerRequests").distinct("id", {
    userId: mine,
  });
  await collection("requestOffers").deleteMany({
    $or: [
      { requestId: { $in: requests } },
      { userId: mine, status: { $in: ["NEW", "KEPT"] } },
    ],
  });
  await collection("playerRequests").deleteMany({ userId: mine });
  await collection("contractParts").deleteMany({
    userId: mine,
    status: "ACTIVE",
  });
  await collection("orgContracts").updateMany(
    { "slots.takenBy.id": mine },
    { $unset: { "slots.$[slot].takenBy": "" } },
    { arrayFilters: [{ "slot.takenBy.id": mine, "slot.end": { $gt: now } }] },
  );
  await collection("orgEvents").deleteMany({
    orgId: null,
    "createdBy.userId": mine,
  });
  await collection("orgEvents").updateMany(
    { "registrations.userId": mine },
    { $pull: { registrations: { userId: mine } } } as Document,
  );
  await collection("timelineBugs").updateMany(
    { affectedBy: mine },
    { $pull: { affectedBy: mine }, $inc: { affectedCount: -1 } } as Document,
  );
  // La dépense compte dans le budget du mois, pas qui l'a faite.
  await collection("chatUsage").updateMany(
    { userId: mine },
    { $unset: { userId: "" } },
  );

  for (const [name, fields] of [
    ...Object.entries(PRIVATE),
    ...Object.entries(TECHNICAL),
  ]) {
    await collection(name).deleteMany(matching(fields, ids));
  }
  if (user?.email) {
    await collection("verifications").deleteMany({
      identifier: `sign-in-otp-${user.email}`,
    });
  }
  await collection("users").deleteOne({ _id: new ObjectId(userId) });
}
