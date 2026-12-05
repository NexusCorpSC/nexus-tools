import { NextRequest, NextResponse } from "next/server";
import { meritRanking } from "@/lib/job-board";
import { contractErrorResponse, sessionActor, unauthorized } from "@/app/api/job-board/session";

/** GET /api/orgs/:orgId/job-board/merit?month=YYYY-MM : le classement du mois. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgId: string }> },
) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { orgId } = await params;
  try {
    return NextResponse.json(
      await meritRanking(actor, orgId, request.nextUrl.searchParams.get("month") ?? undefined),
    );
  } catch (error) {
    return contractErrorResponse(error);
  }
}
