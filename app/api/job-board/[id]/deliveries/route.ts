import { NextRequest, NextResponse } from "next/server";
import { declareDelivery, type DeliveryInput } from "@/lib/job-board";
import {
  contractErrorResponse,
  readJson,
  sessionActor,
  unauthorized,
} from "@/app/api/job-board/session";

/**
 * POST /api/job-board/:id/deliveries
 * Déclare une livraison : `quantity`, `quality`, `how` (deposit | hand |
 * parcel | other), `note`, `inventoryItemId`, `slotId`, `proof` (journal du
 * jeu, relevés de patrouille). Elle attend le réceptionnaire.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { id } = await params;
  const body = await readJson(request);
  try {
    return NextResponse.json(await declareDelivery(actor, id, body as DeliveryInput), {
      status: 201,
    });
  } catch (error) {
    return contractErrorResponse(error);
  }
}
