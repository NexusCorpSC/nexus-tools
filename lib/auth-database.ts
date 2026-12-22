import type {
  Collection,
  CreateIndexesOptions,
  Db,
  Document,
  IndexSpecification,
} from "mongodb";
import db from "@/lib/db";

/**
 * La base donnée à better-auth, qui demande une trentaine de créations
 * d'index à chaque démarrage. En production, chaque nouvelle instance de
 * fonction les renvoyait, pour des index déjà en place : ici elles sont
 * ignorées, et `npm run ensure:indexes` les crée, comme tous les autres. En
 * développement et dans les scripts, rien ne change.
 */
const pending: Promise<unknown>[] = [];
const skipIndexes =
  process.env.NODE_ENV === "production" &&
  process.env.ENSURE_AUTH_INDEXES !== "1";

export function authDatabase(): Db {
  // `client.db()` rend un nouvel objet à chaque appel : le régler ne touche
  // pas au reste du site.
  const database = db.db();
  const open = database.collection.bind(database);

  database.collection = <T extends Document>(
    ...args: Parameters<Db["collection"]>
  ): Collection<T> => {
    const collection = open<T>(...args);
    const create = collection.createIndex.bind(collection);
    collection.createIndex = (
      spec: IndexSpecification,
      options?: CreateIndexesOptions,
    ) => {
      if (skipIndexes) return Promise.resolve("");
      const creation = create(spec, options);
      pending.push(creation);
      return creation;
    };
    return collection;
  };
  return database;
}

/** Attend les index demandés jusqu'ici, et rend les échecs. */
export async function authIndexFailures(): Promise<
  { message: string; code?: unknown }[]
> {
  const results = await Promise.allSettled(pending);
  return results
    .filter((result) => result.status === "rejected")
    .map(({ reason }) => ({
      message: reason instanceof Error ? reason.message : String(reason),
      code: (reason as { code?: unknown } | null)?.code,
    }));
}
