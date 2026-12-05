import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { ObjectId } from "bson";
import { z } from "zod";
import {
  changeContract,
  ContractError,
  createContract,
  declareDelivery,
  getContractDetail,
  leaveContract,
  listJobBoard,
  myOrgIds,
  reviewDelivery,
  takeContract,
  type Actor,
} from "@/lib/job-board";
import {
  CONTRACT_KINDS,
  contractPath,
  contractQuantityLabel,
  DELIVERY_HOWS,
  jobBoardPath,
  MAX_CONTRACT_NOTE,
  MAX_CONTRACT_TITLE,
  MAX_DELIVERY_NOTE,
  MAX_REFUSAL_REASON,
  type ContractDelivery,
  type OrgContract,
} from "@/types/job-board";
import { currentUser, personalTool } from "../auth";
import { confirmParam, confirmWrite, writeOutput } from "../confirm";
import { mdLink, READ_ONLY, siteUrl, toolError, toolResult } from "../format";

/**
 * Le Job Board des organisations (`lib/job-board.ts`) : les mêmes règles que
 * la page `/orgs/<id>/job-board` et l'app. Lire les contrats, en publier
 * (éditeurs), s'engager, déclarer une livraison, la valider ou la refuser.
 */

const searchChallenge = personalTool("search_org_contracts", "contracts:read");
const getChallenge = personalTool("get_org_contract", "contracts:read");
const createChallenge = personalTool("create_org_contract", "contracts:write");
const takeChallenge = personalTool("take_contract", "contracts:write");
const declareChallenge = personalTool("declare_contract_delivery", "contracts:write");
const reviewChallenge = personalTool("review_contract_delivery", "contracts:write");
const closeChallenge = personalTool("close_org_contract", "contracts:write");

const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const contractSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  orgName: z.string(),
  kind: z.string(),
  mode: z.string(),
  title: z.string(),
  note: z.string().optional(),
  name: z.string().optional(),
  unit: z.string().optional(),
  minQuality: z.number().optional(),
  mission: z.object({ id: z.string(), title: z.string() }).optional(),
  place: z.object({ slug: z.string(), name: z.string() }).optional(),
  slots: z
    .array(z.object({ id: z.string(), start: z.string(), end: z.string(), takenBy: z.string().optional() }))
    .optional(),
  target: z.number(),
  validated: z.number(),
  pending: z.number(),
  promised: z.number(),
  remaining: z.number(),
  participants: z.number(),
  status: z.string(),
  receiver: z.string(),
  reward: z.string(),
  meritPerUnit: z.number(),
  dueAt: z.string().optional(),
  recurringEveryDays: z.number().optional(),
  priority: z.boolean(),
  myPart: z
    .object({ engaged: z.boolean(), promised: z.number(), pending: z.number(), validated: z.number() })
    .optional(),
  canReview: z.boolean(),
  canManage: z.boolean(),
  youHold: z.number().optional(),
  url: z.string(),
});

const deliverySchema = z.object({
  id: z.string(),
  userName: z.string(),
  quantity: z.number(),
  quality: z.number().optional(),
  how: z.string(),
  note: z.string().optional(),
  status: z.string(),
  validatedQuantity: z.number().optional(),
  reason: z.string().optional(),
  merit: z.number().optional(),
  reward: z.number().optional(),
  paid: z.boolean(),
  gameLogMission: z.string().optional(),
  patrolNearKm: z.number().optional(),
  maybeSameMissionAs: z.string().optional(),
  createdAt: z.string(),
});

function rewardText(contract: OrgContract): string {
  const reward = contract.reward;
  if (reward.kind === "perUnit") return `${reward.amount} aUEC per ${contract.unit ?? "unit"}`;
  if (reward.kind === "pool") return `${reward.amount} aUEC shared by validated share`;
  if (reward.kind === "text") return reward.text;
  return "none";
}

function shownContract(contract: OrgContract): z.infer<typeof contractSchema> {
  return {
    id: contract.id,
    orgId: contract.orgId,
    orgName: contract.orgName,
    kind: contract.kind,
    mode: contract.mode,
    title: contract.title,
    note: contract.note,
    name: contract.name,
    unit: contract.unit,
    minQuality: contract.minQuality,
    mission: contract.mission && { id: contract.mission.id, title: contract.mission.title },
    place: contract.place,
    slots: contract.slots?.map((slot) => ({
      id: slot.id,
      start: slot.start,
      end: slot.end,
      takenBy: slot.takenBy?.name,
    })),
    target: contract.target,
    validated: contract.validated,
    pending: contract.pending,
    promised: contract.promised,
    remaining: contract.remaining,
    participants: contract.participants,
    status: contract.status,
    receiver: contract.receiver.name,
    reward: rewardText(contract),
    meritPerUnit: contract.meritPerUnit,
    dueAt: contract.dueAt,
    recurringEveryDays: contract.recurrence?.periodDays,
    priority: contract.priority,
    myPart: contract.myPart && {
      engaged: contract.myPart.engaged,
      promised: contract.myPart.promised,
      pending: contract.myPart.pending,
      validated: contract.myPart.validated,
    },
    canReview: contract.canReview,
    canManage: contract.canManage,
    youHold: contract.supply?.quantity,
    url: siteUrl(contractPath(contract.orgId, contract.id)),
  };
}

function shownDelivery(delivery: ContractDelivery): z.infer<typeof deliverySchema> {
  return {
    id: delivery.id,
    userName: delivery.user.name,
    quantity: delivery.quantity,
    quality: delivery.quality,
    how: delivery.how,
    note: delivery.note,
    status: delivery.status,
    validatedQuantity: delivery.validatedQuantity,
    reason: delivery.reason,
    merit: delivery.merit,
    reward: delivery.reward,
    paid: !!delivery.paidAt,
    gameLogMission: delivery.proof?.gameLog?.missionTitle,
    patrolNearKm: delivery.proof?.patrol?.nearKm,
    maybeSameMissionAs: delivery.nearDelivery?.userName,
    createdAt: delivery.createdAt,
  };
}

function objectText(contract: OrgContract): string {
  if (contract.kind === "collect") {
    return `${contractQuantityLabel(contract.target, contract.unit)} of ${contract.name}${contract.minQuality !== undefined ? ` (quality ≥ ${contract.minQuality})` : ""}`;
  }
  if (contract.kind === "mission") return `${contract.target} × mission ${contract.mission?.title}`;
  if (contract.kind === "patrol") return `${contract.target} patrol(s)${contract.place ? ` at ${contract.place.name}` : ""}`;
  return `${contract.target} time(s)`;
}

function contractLine(contract: OrgContract): string {
  const unit = contract.kind === "collect" ? contract.unit : undefined;
  return (
    `- ${mdLink(contract.title, contractPath(contract.orgId, contract.id))} (contract: ${contract.id}, ${contract.orgName}) — ${contract.kind}, ${contract.mode === "solo" ? "individual" : "collective"}: ${objectText(contract)}` +
    ` — ${contractQuantityLabel(contract.validated, unit)} validated, ${contractQuantityLabel(contract.pending, unit)} to validate, ${contractQuantityLabel(contract.remaining, unit)} left` +
    ` — ${contract.status.toLowerCase()}` +
    (contract.reward.kind !== "none" ? ` — pay: ${rewardText(contract)}` : "") +
    ` — merit ${contract.meritPerUnit} per unit` +
    (contract.dueAt ? ` — ${contract.recurrence ? "resets" : "due"} ${contract.dueAt}` : "") +
    (contract.supply ? ` — you hold ${contractQuantityLabel(contract.supply.quantity, contract.unit)}` : "") +
    (contract.myPart?.engaged ? ` — you are committed (${contract.myPart.promised} promised)` : "")
  );
}

function contractError(error: unknown, what: string) {
  if (error instanceof ContractError) {
    return toolError(`${what}: ${error.detail ?? error.code}.`);
  }
  throw error;
}

function actorOf(user: { id: string; name: string }): Actor {
  return { id: new ObjectId(user.id), name: user.name || "?" };
}

/** Une orga du joueur, par son id ou son nom. */
async function resolveOrg(
  userId: ObjectId,
  reference: string,
): Promise<
  { org: Awaited<ReturnType<typeof myOrgIds>>[number] } | { error: ReturnType<typeof toolError> }
> {
  const mine = await myOrgIds(userId);
  const wanted = reference.trim().toLowerCase();
  const org = mine.find((entry) => entry.id === reference || entry.name.toLowerCase() === wanted);
  if (!org) {
    return {
      error: toolError(
        `“${reference}” is not one of your organizations. Yours: ${mine.map((entry) => `${entry.name} (id: ${entry.id})`).join(", ") || "none"}.`,
      ),
    };
  }
  return { org };
}

export function registerJobBoardTools(server: McpServer) {
  server.registerTool(
    "search_org_contracts",
    {
      title: "Browse my organizations' Job Board",
      description:
        "List the contracts of the Job Board of the player's organizations (or one of them): resources to collect, game missions to complete, patrol shifts, free tasks; individual or collective. Shows progress (only validated deliveries count), pay, merit, and what the player's inventory holds. `tab`: board (open, default), mine (where the player is committed), review (deliveries the player can validate), done.",
      inputSchema: z.object({
        org: z.string().optional().describe("Organization id or name; all the player's organizations by default"),
        tab: z.enum(["board", "mine", "review", "done"]).optional(),
        kind: z.enum(CONTRACT_KINDS).optional(),
        query: z.string().optional().describe("Words of the title, material, mission or place"),
      }),
      outputSchema: z.object({ contracts: z.array(contractSchema), toReview: z.number() }),
      annotations: READ_ONLY,
      scopeChallenge: searchChallenge,
    },
    async ({ org, tab, kind, query }, ctx) => {
      const user = await currentUser(ctx);
      const actor = actorOf(user);
      let orgIds: string[];
      if (org) {
        const resolved = await resolveOrg(actor.id, org);
        if ("error" in resolved) return resolved.error;
        orgIds = [resolved.org.id];
      } else {
        orgIds = (await myOrgIds(actor.id)).map((entry) => entry.id);
      }
      if (orgIds.length === 0) return toolError("The player belongs to no organization.");
      const boards = await Promise.all(
        orgIds.map((id) => listJobBoard(actor, id, { tab, kind, q: query })),
      );
      const contracts = boards.flatMap((board) => board.contracts);
      const toReview = boards.reduce((sum, board) => sum + board.toReview, 0);
      const links = boards.map((board) => mdLink(`${board.org.name} Job Board`, jobBoardPath(board.org.id))).join(", ");
      return toolResult(
        { contracts: contracts.map(shownContract), toReview },
        (contracts.length
          ? `${contracts.length} contract(s) on ${links}:\n${contracts.map(contractLine).join("\n")}`
          : `No contract matches on ${links}.`) +
          (toReview > 0 ? `\n\n${toReview} delivery(ies) wait for the player's validation.` : ""),
      );
    },
  );

  server.registerTool(
    "get_org_contract",
    {
      title: "Read a Job Board contract",
      description:
        "Read one contract of an organization's Job Board: its details, patrol shifts, who is committed and how much, the deliveries of the current cycle with their status and the proofs that help the validator (game log, NPS readings), and the player's inventory lots that count.",
      inputSchema: z.object({ contractId: z.string().describe("Contract id, from search_org_contracts") }),
      outputSchema: z.object({
        contract: contractSchema,
        commitments: z.array(
          z.object({ userName: z.string(), promised: z.number(), validated: z.number(), pending: z.number() }),
        ),
        deliveries: z.array(deliverySchema),
        lots: z.array(z.object({ id: z.string(), quantity: z.number(), quality: z.number().optional(), locationName: z.string().optional() })),
      }),
      annotations: READ_ONLY,
      scopeChallenge: getChallenge,
    },
    async ({ contractId }, ctx) => {
      const user = await currentUser(ctx);
      try {
        const detail = await getContractDetail(actorOf(user), contractId);
        const { contract, parts, deliveries, lots } = detail;
        return toolResult(
          {
            contract: shownContract(contract),
            commitments: parts.map((part) => ({
              userName: part.user.name,
              promised: part.promised,
              validated: part.validated,
              pending: part.pending,
            })),
            deliveries: deliveries.map(shownDelivery),
            lots: lots.map((lot) => ({ id: lot.id, quantity: lot.quantity, quality: lot.quality, locationName: lot.locationName })),
          },
          contractLine(contract) +
            (contract.note ? `\nInstructions: “${contract.note}”` : "") +
            (contract.slots?.length
              ? `\n\nShifts:\n${contract.slots.map((slot) => `- ${slot.start} → ${slot.end} (shift: ${slot.id}): ${slot.takenBy?.name ?? "free"}`).join("\n")}`
              : "") +
            (parts.length
              ? `\n\nCommitted: ${parts.map((part) => `${part.user.name} (${part.promised} promised, ${part.validated} validated, ${part.pending} to validate)`).join(", ")}`
              : "\n\nNobody committed yet.") +
            (deliveries.length
              ? `\n\nDeliveries:\n${deliveries
                  .map(
                    (one) =>
                      `- ${one.user.name}: ${contractQuantityLabel(one.quantity, contract.unit)} — ${one.status.toLowerCase()} (delivery: ${one.id})` +
                      (one.reason ? ` — “${one.reason}”` : "") +
                      (one.proof?.gameLog ? ` — game log: ${one.proof.gameLog.missionTitle}` : "") +
                      (one.nearDelivery ? ` — maybe the same shared mission as ${one.nearDelivery.userName}'s` : ""),
                  )
                  .join("\n")}`
              : "") +
            (lots.length
              ? `\n\nYour lots that count:\n${lots.map((lot) => `- lot ${lot.id}: ${contractQuantityLabel(lot.quantity, contract.unit)}${lot.quality !== undefined ? `, quality ${lot.quality}` : ""}${lot.locationName ? ` at ${lot.locationName}` : ""}`).join("\n")}`
              : ""),
        );
      } catch (error) {
        return contractError(error, "Cannot read the contract");
      }
    },
  );

  server.registerTool(
    "create_org_contract",
    {
      title: "Post a Job Board contract",
      description:
        "Post a contract on an organization's Job Board (editors only): collect (a resource or items: name, target quantity, SCU/cSCU, minimum quality), mission (a game mission id from search_missions, number of completions), patrol (a place slug and shifts), or task. Individual (one taker) or collective. Pay per unit, a shared pool or free text; merit points per validated unit; a receiver who validates deliveries; optional due date or recurrence (every 1, 7 or 14 days). Members are told. Asks the user to confirm first.",
      inputSchema: z.object({
        org: z.string().describe("Organization id or name"),
        kind: z.enum(CONTRACT_KINDS),
        mode: z.enum(["solo", "team"]).optional().describe("solo = one member takes it; team (default) = several contribute"),
        title: z.string().min(1).max(MAX_CONTRACT_TITLE),
        note: z.string().max(MAX_CONTRACT_NOTE).optional().describe("Instructions: where to drop, whom to hand to"),
        name: z.string().optional().describe("collect: catalogue name (e.g. Iron) or free text"),
        unit: z.enum(["SCU", "cSCU"]).nullable().optional().describe("collect: SCU by default for a resource; null for a count of objects"),
        minQuality: z.number().int().min(0).max(1000).optional(),
        missionId: z.string().optional().describe("mission: id from search_missions"),
        placeSlug: z.string().optional().describe("patrol: place slug from search_places"),
        slots: z
          .array(z.object({ start: z.string(), end: z.string() }))
          .max(50)
          .optional()
          .describe("patrol: shifts (ISO date-times); each counts as one patrol"),
        target: z.number().positive().optional().describe("How many: quantity, completions, patrols or times (1 by default except collect)"),
        perPlayerCap: z.number().positive().optional(),
        maxParticipants: z.number().int().positive().optional(),
        receiver: z.string().optional().describe("Member who validates deliveries (user id); the player by default"),
        reward: z
          .object({
            kind: z.enum(["none", "perUnit", "pool", "text"]),
            amount: z.number().int().positive().optional().describe("aUEC, for perUnit and pool"),
            text: z.string().max(200).optional(),
          })
          .optional(),
        meritPerUnit: z.number().min(0).max(1000).optional(),
        dueAt: z.string().optional().describe("ISO date-time; for a recurring contract, end of the first cycle"),
        recurringEveryDays: z.union([z.literal(1), z.literal(7), z.literal(14)]).optional(),
        priority: z.boolean().optional(),
        confirm: confirmParam,
      }),
      outputSchema: writeOutput({ contract: contractSchema }),
      annotations: WRITE,
      scopeChallenge: createChallenge,
    },
    async (args, ctx) => {
      const user = await currentUser(ctx);
      const actor = actorOf(user);
      const resolved = await resolveOrg(actor.id, args.org);
      if ("error" in resolved) return resolved.error;
      if (!resolved.org.editor) return toolError(`Only editors of ${resolved.org.name} post contracts.`);
      const summary =
        `Post on the ${resolved.org.name} Job Board the ${args.mode === "solo" ? "individual" : "collective"} ${args.kind} contract “${args.title}”` +
        (args.target ? ` (target ${args.target}${args.kind === "collect" ? ` ${args.unit === null ? "units" : (args.unit ?? "SCU")}` : ""})` : "") +
        (args.reward && args.reward.kind !== "none"
          ? `, pay ${args.reward.kind === "text" ? args.reward.text : `${args.reward.amount} aUEC ${args.reward.kind === "pool" ? "shared" : "per unit"}`}`
          : "") +
        (args.recurringEveryDays ? `, renewed every ${args.recurringEveryDays} day(s)` : "") +
        (args.dueAt ? `, due ${args.dueAt}` : "") +
        ". Members will be told.";
      const confirmation = confirmWrite(ctx, summary, args.confirm);
      if (!confirmation.confirmed) return confirmation.result;
      try {
        const contract = await createContract(actor, resolved.org.id, {
          kind: args.kind,
          mode: args.mode,
          title: args.title,
          note: args.note,
          name: args.name,
          unit: args.unit,
          minQuality: args.minQuality,
          missionId: args.missionId,
          placeSlug: args.placeSlug,
          slots: args.slots,
          target: args.target,
          perPlayerCap: args.perPlayerCap,
          maxParticipants: args.maxParticipants,
          receiverId: args.receiver,
          reward: args.reward,
          meritPerUnit: args.meritPerUnit,
          dueAt: args.dueAt,
          recurrence: args.recurringEveryDays ? { periodDays: args.recurringEveryDays } : null,
          priority: args.priority,
        });
        return toolResult(
          { status: "done", summary, contract: shownContract(contract) },
          `Done: ${mdLink(contract.title, contractPath(contract.orgId, contract.id))} is on the Job Board (contract: ${contract.id}).`,
        );
      } catch (error) {
        return contractError(error, "Nothing was posted");
      }
    },
  );

  server.registerTool(
    "take_contract",
    {
      title: "Commit to a contract",
      description:
        "Commit the player to a Job Board contract, with an optional promised quantity (a promise blocks nobody) and patrol shifts to take; calling again updates the promise. `leave: true` withdraws the commitment (and frees the shifts), or gives back one shift with `slotIds`. An individual contract can be taken by one member only. Asks the user to confirm first.",
      inputSchema: z.object({
        contractId: z.string(),
        promised: z.number().min(0).optional(),
        slotIds: z.array(z.string()).max(50).optional().describe("Patrol shift ids, from get_org_contract"),
        leave: z.boolean().optional(),
        confirm: confirmParam,
      }),
      outputSchema: writeOutput({ contract: contractSchema }),
      annotations: WRITE,
      scopeChallenge: takeChallenge,
    },
    async (args, ctx) => {
      const user = await currentUser(ctx);
      const actor = actorOf(user);
      const summary = args.leave
        ? args.slotIds?.length
          ? `Give back ${args.slotIds.length} shift(s) of contract ${args.contractId}.`
          : `Withdraw your commitment from contract ${args.contractId}.`
        : `Commit to contract ${args.contractId}` +
          (args.promised !== undefined ? `, promising ${args.promised}` : "") +
          (args.slotIds?.length ? `, taking ${args.slotIds.length} shift(s)` : "") +
          ".";
      const confirmation = confirmWrite(ctx, summary, args.confirm);
      if (!confirmation.confirmed) return confirmation.result;
      try {
        if (args.leave) {
          if (args.slotIds?.length) {
            for (const slotId of args.slotIds) await leaveContract(actor, args.contractId, slotId);
          } else {
            await leaveContract(actor, args.contractId);
          }
          const { contract } = await getContractDetail(actor, args.contractId);
          return toolResult({ status: "done", summary, contract: shownContract(contract) }, `Done: ${summary}`);
        }
        const contract = await takeContract(actor, args.contractId, {
          promised: args.promised,
          slotIds: args.slotIds,
        });
        return toolResult(
          { status: "done", summary, contract: shownContract(contract) },
          `Done: you are committed to ${mdLink(contract.title, contractPath(contract.orgId, contract.id))}.`,
        );
      } catch (error) {
        return contractError(error, "Nothing changed");
      }
    },
  );

  server.registerTool(
    "declare_contract_delivery",
    {
      title: "Declare a contract delivery",
      description:
        "Declare what the player delivered on a Job Board contract: a quantity (and quality, inventory lot, how it was handed over) for a collect, a completed mission, a patrol shift, a task done. It waits for the contract's receiver: only validated deliveries count. A mission shared in game counts once: only one team member declares it. Asks the user to confirm first.",
      inputSchema: z.object({
        contractId: z.string(),
        quantity: z.number().positive().optional().describe("In the contract's unit; 1 by default for a mission, patrol or task"),
        quality: z.number().int().min(0).max(1000).optional(),
        how: z.enum(DELIVERY_HOWS).optional().describe("deposit (default), hand, parcel (a Nexus parcel is only a way to hand over), other"),
        note: z.string().max(MAX_DELIVERY_NOTE).optional(),
        lotId: z.string().optional().describe("Inventory lot it comes from (get_org_contract lists them); validation takes it from the lot"),
        slotId: z.string().optional().describe("Patrol shift id"),
        missionTitle: z.string().optional().describe("Mission: the title as the game showed it, if known"),
        confirm: confirmParam,
      }),
      outputSchema: writeOutput({ delivery: deliverySchema }),
      annotations: WRITE,
      scopeChallenge: declareChallenge,
    },
    async (args, ctx) => {
      const user = await currentUser(ctx);
      const summary =
        `Declare a delivery${args.quantity ? ` of ${args.quantity}` : ""}${args.quality !== undefined ? ` (quality ${args.quality})` : ""} on contract ${args.contractId}` +
        (args.note ? `: “${args.note}”` : "") +
        ". The receiver will validate it.";
      const confirmation = confirmWrite(ctx, summary, args.confirm);
      if (!confirmation.confirmed) return confirmation.result;
      try {
        const delivery = await declareDelivery(actorOf(user), args.contractId, {
          quantity: args.quantity,
          quality: args.quality,
          how: args.how,
          note: args.note,
          inventoryItemId: args.lotId,
          slotId: args.slotId,
          ...(args.missionTitle && {
            proof: { gameLog: { missionTitle: args.missionTitle, at: new Date().toISOString() } },
          }),
        });
        return toolResult(
          { status: "done", summary, delivery: shownDelivery(delivery) },
          `Done: delivery ${delivery.id} declared; it waits for the receiver's validation.`,
        );
      } catch (error) {
        return contractError(error, "Nothing was declared");
      }
    },
  );

  server.registerTool(
    "review_contract_delivery",
    {
      title: "Validate, refuse or pay a delivery",
      description:
        "For the contract's receiver or an organization editor: validate a pending delivery (all of it, or part with `quantity`), refuse it with a reason, or mark a validated delivery as paid. The deliverer can withdraw their own pending delivery. Validation gives merit and pay, and takes the quantity from the deliverer's inventory lot when one was given. Asks the user to confirm first.",
      inputSchema: z.object({
        deliveryId: z.string().describe("Delivery id, from get_org_contract or search_org_contracts tab review"),
        action: z.enum(["validate", "refuse", "pay", "withdraw"]),
        quantity: z.number().positive().optional().describe("validate: the part accepted"),
        reason: z.string().max(MAX_REFUSAL_REASON).optional().describe("Required to refuse"),
        confirm: confirmParam,
      }),
      outputSchema: writeOutput({ delivery: deliverySchema }),
      annotations: WRITE,
      scopeChallenge: reviewChallenge,
    },
    async (args, ctx) => {
      const user = await currentUser(ctx);
      const summary =
        args.action === "validate"
          ? `Validate delivery ${args.deliveryId}${args.quantity ? ` for ${args.quantity}` : ""}.`
          : args.action === "refuse"
            ? `Refuse delivery ${args.deliveryId}: “${args.reason ?? ""}”.`
            : args.action === "pay"
              ? `Mark delivery ${args.deliveryId} as paid.`
              : `Withdraw your delivery ${args.deliveryId}.`;
      const confirmation = confirmWrite(ctx, summary, args.confirm);
      if (!confirmation.confirmed) return confirmation.result;
      try {
        const delivery = await reviewDelivery(actorOf(user), args.deliveryId, {
          action: args.action,
          quantity: args.quantity,
          reason: args.reason,
        });
        return toolResult(
          { status: "done", summary, delivery: shownDelivery(delivery) },
          `Done: delivery ${delivery.id} is ${delivery.status.toLowerCase()}${delivery.merit !== undefined ? ` (+${delivery.merit} merit)` : ""}.`,
        );
      } catch (error) {
        return contractError(error, "Nothing changed");
      }
    },
  );

  server.registerTool(
    "close_org_contract",
    {
      title: "Close or reopen a contract",
      description:
        "For organization editors: close a Job Board contract (pending deliveries can still be validated) or reopen a closed one (a filled one reopens when its target is raised). Asks the user to confirm first.",
      inputSchema: z.object({
        contractId: z.string(),
        action: z.enum(["close", "reopen"]),
        confirm: confirmParam,
      }),
      outputSchema: writeOutput({ contract: contractSchema }),
      annotations: WRITE,
      scopeChallenge: closeChallenge,
    },
    async (args, ctx) => {
      const user = await currentUser(ctx);
      const summary = `${args.action === "close" ? "Close" : "Reopen"} contract ${args.contractId}.`;
      const confirmation = confirmWrite(ctx, summary, args.confirm);
      if (!confirmation.confirmed) return confirmation.result;
      try {
        const contract = await changeContract(actorOf(user), args.contractId, { action: args.action });
        return toolResult(
          { status: "done", summary, contract: shownContract(contract) },
          `Done: ${mdLink(contract.title, contractPath(contract.orgId, contract.id))} is ${contract.status.toLowerCase()}.`,
        );
      } catch (error) {
        return contractError(error, "Nothing changed");
      }
    },
  );
}
