import { NextRequest, NextResponse } from "next/server";
import { changeContract, getContractDetail, type ContractChange } from "@/lib/job-board";
import {
  contractErrorResponse,
  readJson,
  sessionActor,
  unauthorized,
} from "@/app/api/job-board/session";

/** GET /api/job-board/:id : la fiche d'un contrat, ses engagements et ses livraisons. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { id } = await params;
  try {
    return NextResponse.json(await getContractDetail(actor, id));
  } catch (error) {
    return contractErrorResponse(error);
  }
}

/**
 * PATCH /api/job-board/:id
 * Modifie un contrat (éditeurs), ou `action` : close | reopen.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { id } = await params;
  const body = await readJson(request);
  try {
    return NextResponse.json(await changeContract(actor, id, body as ContractChange));
  } catch (error) {
    return contractErrorResponse(error);
  }
}
