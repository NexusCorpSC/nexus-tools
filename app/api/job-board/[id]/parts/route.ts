import { NextRequest, NextResponse } from "next/server";
import { leaveContract, takeContract, type TakeInput } from "@/lib/job-board";
import {
  contractErrorResponse,
  readJson,
  sessionActor,
  unauthorized,
} from "@/app/api/job-board/session";

/**
 * POST /api/job-board/:id/parts
 * M'engage : `promised` (ce que je compte livrer, sans rien bloquer),
 * `slotIds` (créneaux d'une patrouille). Rappeler met à jour.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { id } = await params;
  const body = await readJson(request);
  try {
    return NextResponse.json(await takeContract(actor, id, body as TakeInput));
  } catch (error) {
    return contractErrorResponse(error);
  }
}

/** DELETE /api/job-board/:id/parts[?slot=<id>] : me désengage, ou rends un créneau. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { id } = await params;
  try {
    await leaveContract(actor, id, request.nextUrl.searchParams.get("slot") ?? undefined);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return contractErrorResponse(error);
  }
}
