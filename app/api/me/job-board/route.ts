import { NextRequest, NextResponse } from "next/server";
import { getAppJobBoard } from "@/lib/job-board";
import { sessionActor, unauthorized } from "@/app/api/job-board/session";

/**
 * GET /api/me/job-board?since=<ISO>
 * Pour l'app : mes engagements, les contrats ouverts de mes orgas (que l'app
 * rapproche du journal du jeu et de l'inventaire) et, depuis `since`, ce qui
 * mérite une notification. L'app renvoie `now` comme prochain `since`.
 */
export async function GET(request: NextRequest) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const raw = request.nextUrl.searchParams.get("since");
  const since = raw ? new Date(raw) : undefined;
  if (since && Number.isNaN(since.getTime())) {
    return NextResponse.json({ error: "Invalid since" }, { status: 400 });
  }
  return NextResponse.json(await getAppJobBoard(actor, since?.toISOString()));
}
