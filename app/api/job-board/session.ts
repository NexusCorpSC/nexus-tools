import { NextResponse } from "next/server";
import { ContractError } from "@/lib/job-board";

export { readJson, sessionActor, unauthorized } from "@/app/api/requests/session";

/** Les refus connus reviennent par leur code, que le site et l'app traduisent. */
export function contractErrorResponse(error: unknown) {
  if (error instanceof ContractError) {
    return NextResponse.json(
      { error: error.code, detail: error.detail },
      { status: error.status },
    );
  }
  throw error;
}
