import "server-only";

import type { ClientSession } from "mongodb";
import db from "@/lib/db";

/**
 * Plusieurs écritures, toutes ou aucune. `run` reçoit la session à passer à
 * chaque lecture et écriture ; une erreur annule tout. MongoDB la relance si
 * une autre écriture touche les mêmes documents : elle ne doit donc rien faire
 * d'irréversible hors de la base (e-mail, stockage).
 */
export async function inTransaction<T>(
  run: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const session = db.startSession();
  try {
    return await session.withTransaction(() => run(session));
  } finally {
    await session.endSession();
  }
}
