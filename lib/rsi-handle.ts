import "server-only";

import { ObjectId } from "bson";
import db from "@/lib/db";

/**
 * Le pseudo RSI d'un joueur (son nom en jeu), qu'il renseigne lui-même sur
 * son profil. La marketplace ne le montre à l'autre partie qu'une fois la
 * commande confirmée, pour qu'ils s'ajoutent en contact au rendez-vous.
 */
export const RSI_HANDLE_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

/** Le pseudo nettoyé, `null` pour l'effacer, ou `undefined` s'il est invalide. */
export function parseRsiHandle(value: unknown): string | null | undefined {
  if (typeof value !== "string") return undefined;
  const handle = value.trim();
  if (!handle) return null;
  return RSI_HANDLE_PATTERN.test(handle) ? handle : undefined;
}

export async function getRsiHandle(userId: ObjectId): Promise<string | null> {
  const user = await db
    .db()
    .collection("users")
    .findOne({ _id: userId }, { projection: { rsiHandle: 1 } });
  return typeof user?.rsiHandle === "string" ? user.rsiHandle : null;
}

/** Les pseudos de plusieurs joueurs, par identifiant. */
export async function getRsiHandles(
  userIds: ObjectId[],
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (userIds.length === 0) return result;
  const users = await db
    .db()
    .collection("users")
    .find(
      { _id: { $in: userIds }, rsiHandle: { $type: "string" } },
      { projection: { rsiHandle: 1 } },
    )
    .toArray();
  for (const user of users) result.set(user._id.toString(), user.rsiHandle);
  return result;
}

export async function setRsiHandle(userId: ObjectId, handle: string | null) {
  await db
    .db()
    .collection("users")
    .updateOne(
      { _id: userId },
      handle ? { $set: { rsiHandle: handle } } : { $unset: { rsiHandle: "" } },
    );
}
