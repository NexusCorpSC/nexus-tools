import { NextResponse } from "next/server";
import { listReviewQueue } from "@/lib/job-board";
import { contractErrorResponse, sessionActor, unauthorized } from "@/app/api/job-board/session";

/** GET /api/orgs/:orgId/job-board/review : les livraisons que je peux valider. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orgId: string }> },
) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { orgId } = await params;
  try {
    return NextResponse.json({ items: await listReviewQueue(actor, orgId) });
  } catch (error) {
    return contractErrorResponse(error);
  }
}
