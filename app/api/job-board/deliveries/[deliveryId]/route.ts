import { NextRequest, NextResponse } from "next/server";
import { reviewDelivery, type ReviewInput } from "@/lib/job-board";
import {
  contractErrorResponse,
  readJson,
  sessionActor,
  unauthorized,
} from "@/app/api/job-board/session";

/**
 * PATCH /api/job-board/deliveries/:deliveryId
 * `action` : validate (`quantity` pour une validation partielle), refuse
 * (`reason`), pay, ou withdraw (le livreur, tant qu'elle attend).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ deliveryId: string }> },
) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { deliveryId } = await params;
  const body = await readJson(request);
  try {
    return NextResponse.json(await reviewDelivery(actor, deliveryId, body as ReviewInput));
  } catch (error) {
    return contractErrorResponse(error);
  }
}
