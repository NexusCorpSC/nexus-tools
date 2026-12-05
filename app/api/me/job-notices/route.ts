import { NextResponse } from "next/server";
import {
  getJobAlertsOff,
  listJobNotices,
  markJobNoticesSeen,
  setJobAlertsOff,
} from "@/lib/job-board";
import { readJson, sessionActor, unauthorized } from "@/app/api/job-board/session";

/** GET /api/me/job-notices : la cloche du Job Board, et si les nouveaux contrats sont annoncés. */
export async function GET() {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const [list, alertsOff] = await Promise.all([listJobNotices(actor.id), getJobAlertsOff(actor.id)]);
  return NextResponse.json({ ...list, alertsOff });
}

/**
 * POST /api/me/job-notices
 * Sans corps : tout est vu. Avec `alertsOff` : couper ou rétablir l'annonce
 * des nouveaux contrats de mes orgas.
 */
export async function POST(request: Request) {
  const actor = await sessionActor();
  if (!actor) return unauthorized();
  const body = await readJson(request);
  if (typeof body.alertsOff === "boolean") {
    await setJobAlertsOff(actor.id, body.alertsOff);
    return NextResponse.json({ alertsOff: body.alertsOff });
  }
  await markJobNoticesSeen(actor.id);
  return new NextResponse(null, { status: 204 });
}
