"use server";

import { assertText } from "@/lib/action-args";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ObjectId } from "mongodb";
import {
  AccountDeletionBlocked,
  deleteAccount,
  type DeletionBlocker,
} from "@/lib/account-data";
import { auth } from "@/lib/auth";
import { setLeaderboardVisibility } from "@/lib/gamification";
import db from "@/lib/db";

/** Se retirer du classement public des contributeurs, ou y revenir. */
export async function setLeaderboardHiddenAction(hidden: boolean) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) throw new Error("Unauthorized");
  await setLeaderboardVisibility(
    new ObjectId(session.user.id),
    hidden === true,
  );
  revalidatePath("/classement");
  revalidatePath("/contributions");
}

/**
 * Retire l'accès d'une application connectée (un assistant MCP) : le
 * consentement disparaît, et ses jetons de rafraîchissement sont révoqués pour
 * qu'elle ne puisse plus en obtenir de nouveaux. Le jeton d'accès en cours
 * reste valable jusqu'à son expiration (une heure au plus).
 */
export async function revokeConnectedAppAction(consentId: string) {
  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session?.user) throw new Error("Unauthorized");
  assertText(consentId, 200);

  const consent = await auth.api.getOAuthConsent({
    query: { id: consentId },
    headers: requestHeaders,
  });
  await auth.api.deleteOAuthConsent({
    body: { id: consentId },
    headers: requestHeaders,
  });

  const userIds: (string | ObjectId)[] = [session.user.id];
  if (ObjectId.isValid(session.user.id))
    userIds.push(new ObjectId(session.user.id));
  await db
    .db()
    .collection("oauthRefreshTokens")
    .updateMany(
      { clientId: consent.clientId, userId: { $in: userIds }, revoked: null },
      { $set: { revoked: new Date() } },
    );
  revalidatePath("/settings");
}

/** Une session plus ancienne ne suffit pas pour un geste sans retour. */
const FRESH_SESSION_MS = 60 * 60 * 1000;

export type DeleteAccountResult =
  | { ok: true }
  | { ok: false; reason: "stale" | "mismatch" }
  | { ok: false; reason: "blocked"; blockers: DeletionBlocker[] };

/**
 * Supprime le compte du joueur connecté, et lui seul. Il recopie son adresse
 * e-mail et doit s'être connecté dans l'heure : un poste laissé ouvert ne
 * suffit pas.
 */
export async function deleteAccountAction(
  typedEmail: string,
): Promise<DeleteAccountResult> {
  assertText(typedEmail, 320);
  const session = await auth.api.getSession({
    headers: await headers(),
    // La session en base, pas sa copie dans le cookie.
    query: { disableCookieCache: true },
  });
  if (!session?.user) throw new Error("Unauthorized");
  if (
    typedEmail.trim().toLowerCase() !== session.user.email.trim().toLowerCase()
  ) {
    return { ok: false, reason: "mismatch" };
  }
  const age = Date.now() - new Date(session.session.createdAt).getTime();
  if (age > FRESH_SESSION_MS) return { ok: false, reason: "stale" };

  try {
    await deleteAccount(session.user.id);
  } catch (error) {
    if (error instanceof AccountDeletionBlocked) {
      return { ok: false, reason: "blocked", blockers: error.blockers };
    }
    throw error;
  }
  return { ok: true };
}
