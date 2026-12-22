/** Les notifications du Job Board, sur le site et dans l'app. */
import "server-only";
import { ObjectId } from "bson";
import { type ContractNotice, contractPath } from "@/types/job-board";
import {
  type DbContract,
  type DbNotice,
  MAX_NOTIFIED,
  type OrgAccess,
  notices,
  users,
} from "@/lib/job-board/store";

// ─── Notifications ───────────────────────────────────────────────────────────

export async function notify(
  userIds: ObjectId[],
  fields: Omit<DbNotice, "_id" | "userId" | "at">,
) {
  if (userIds.length === 0) return;
  const at = new Date();
  await notices().insertMany(
    userIds.map((userId) => ({ _id: new ObjectId(), userId, at, ...fields })),
  );
}

/** Prévient les membres d'un nouveau contrat, sauf l'auteur et ceux qui l'ont coupé. */
export async function announce(doc: DbContract, org: OrgAccess["org"]) {
  const ids = org.members
    .map((member) => member.userId)
    .filter((id) => !id.equals(doc.createdBy.id));
  if (ids.length === 0) return;
  const muted = new Set(
    (
      await users()
        .find(
          { _id: { $in: ids }, jobAlertsOff: true },
          { projection: { _id: 1 } },
        )
        .toArray()
    ).map((user) => String(user._id)),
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
  const user = await users().findOne(
    { _id: userId },
    { projection: { jobAlertsOff: 1 } },
  );
  return user?.jobAlertsOff === true;
}

export async function setJobAlertsOff(userId: ObjectId, off: boolean) {
  await users().updateOne(
    { _id: userId },
    off ? { $set: { jobAlertsOff: true } } : { $unset: { jobAlertsOff: "" } },
  );
}

export function toNotice(doc: DbNotice): ContractNotice {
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
export async function listJobNotices(
  userId: ObjectId,
): Promise<{ notices: ContractNotice[]; unseen: number }> {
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
  await notices().updateMany(
    { userId, seenAt: { $exists: false } },
    { $set: { seenAt: new Date() } },
  );
}
