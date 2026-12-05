import { NextRequest, NextResponse } from "next/server";
import { createContract, listJobBoard, type ContractInput } from "@/lib/job-board";
import { isContractKind, JOB_BOARD_TABS, type JobBoardTab } from "@/types/job-board";
import {
  contractErrorResponse,
  readJson,
  sessionActor,
  unauthorized,
} from "@/app/api/job-board/session";

/**
 * GET /api/orgs/:orgId/job-board
 * Le Job Board de l'orga, réservé à ses membres. Paramètres : `tab`
 * (board | mine | review | done), `kind` (collect | mission | patrol | task), `q`.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgId: string }> },
) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { orgId } = await params;
  const sp = request.nextUrl.searchParams;
  const tab = sp.get("tab");
  const kind = sp.get("kind");
  try {
    return NextResponse.json(
      await listJobBoard(actor, orgId, {
        tab: (JOB_BOARD_TABS as string[]).includes(tab ?? "") ? (tab as JobBoardTab) : undefined,
        kind: isContractKind(kind) ? kind : undefined,
        q: sp.get("q") ?? undefined,
      }),
    );
  } catch (error) {
    return contractErrorResponse(error);
  }
}

/**
 * POST /api/orgs/:orgId/job-board
 * Publie un contrat (éditeurs) : voir `ContractInput` dans `lib/job-board.ts`.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orgId: string }> },
) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const { orgId } = await params;
  const body = await readJson(request);
  try {
    return NextResponse.json(await createContract(actor, orgId, body as ContractInput), {
      status: 201,
    });
  } catch (error) {
    return contractErrorResponse(error);
  }
}
