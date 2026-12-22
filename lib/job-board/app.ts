/** Ce que l'app de bureau et la cloche du site demandent au Job Board. */
import "server-only";
import { ObjectId } from "bson";
import { organizations } from "@/lib/orgs";
import type { AppJobBoardSummary, AppOpenContract } from "@/types/job-board";
import {
  type Actor,
  BOARD_LIMIT,
  contracts,
  deliveries,
  myOrgIds,
  notices,
  parts,
} from "@/lib/job-board/store";
import { maintain } from "@/lib/job-board/upkeep";
import { countUnseenJobNotices, toNotice } from "@/lib/job-board/notices";
import { countToReview, describe, sortBoard } from "@/lib/job-board/read";

/** Le délai laissé à une notice pour être écrite avant que l'app la lise. */
const NOTICE_SETTLE_MS = 5_000;
const APP_EVENTS_LIMIT = 50;

/**
 * Ce que l'app lit chaque minute : mes engagements, les contrats ouverts de
 * mes orgas (pour rapprocher le journal du jeu et l'inventaire), les nouvelles.
 */
export async function getAppJobBoard(
  actor: Actor,
  since?: string,
): Promise<AppJobBoardSummary> {
  const cutoff = new Date(Date.now() - NOTICE_SETTLE_MS);
  const sinceDate = since ? new Date(since) : null;
  const orgs = await myOrgIds(actor.id);
  await Promise.all(orgs.map((org) => maintain(org.id)));
  const orgIds = orgs.map((org) => org.id);
  const access = new Map(
    orgs.map((org) => [org.id, { name: org.name, editor: org.editor }]),
  );
  const now = new Date();
  const [myContractIds, myPending, openDocs, events, unseen] =
    await Promise.all([
      parts().distinct("contractId", {
        userId: actor.id,
        status: "ACTIVE",
        orgId: { $in: orgIds },
      }),
      deliveries().distinct("contractId", {
        userId: actor.id,
        status: "PENDING",
        orgId: { $in: orgIds },
      }),
      contracts()
        .find({
          orgId: { $in: orgIds },
          status: "OPEN",
          $or: [
            { dueAt: { $exists: false } },
            { dueAt: { $gt: now } },
            { recurrence: { $exists: true } },
          ],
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
  const mineDocs = await contracts()
    .find({ id: { $in: [...mineIds] } })
    .toArray();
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
      .map((one): AppOpenContract => ({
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
      })),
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

/** La cloche de la barre du haut : les nouvelles, et si le joueur est dans une orga. */
export async function jobBellState(
  userId: ObjectId,
): Promise<{ unseen: number; inOrg: boolean }> {
  const [unseen, orgs] = await Promise.all([
    countUnseenJobNotices(userId),
    organizations().countDocuments({ "members.userId": userId }, { limit: 1 }),
  ]);
  return { unseen, inOrg: orgs > 0 };
}
