import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { exportAccount } from "@/lib/account-data";
import { auth } from "@/lib/auth";

/** GET /api/me/export : toutes les données du joueur, en un fichier JSON. */
export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const data = await exportAccount(session.user.id);
  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="nexus-tools-${data.exportedAt.slice(0, 10)}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
