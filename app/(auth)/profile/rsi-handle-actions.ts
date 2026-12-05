"use server";

import { ObjectId } from "bson";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { parseRsiHandle, setRsiHandle } from "@/lib/rsi-handle";

/** Enregistre (ou efface, s'il est vide) le pseudo RSI du joueur connecté. */
export async function saveRsiHandle(
  value: unknown,
): Promise<{ ok: true; handle: string | null } | { ok: false }> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return { ok: false };
  const handle = parseRsiHandle(value);
  if (handle === undefined) return { ok: false };
  await setRsiHandle(new ObjectId(session.user.id), handle);
  revalidatePath("/profile");
  return { ok: true, handle };
}
