import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, inject } from "vitest";

const uri = new URL(inject("mongoUri"));
uri.pathname = `/test-${randomUUID()}`;
// Lu par `lib/db.ts` à son import, que les fichiers de tests font après.
process.env.MONGODB_URI = uri.toString();

beforeEach(async () => {
  const { default: db } = await import("@/lib/db");
  await db.db().dropDatabase();
  // Les transactions n'aiment pas créer une collection : autant qu'elles y soient.
  for (const name of [
    "inventoryItems",
    "parcels",
    "shopItems",
    "shopOrders",
    "shopStockMovements",
    "carts",
  ]) {
    await db.db().createCollection(name);
  }
  await db.db().collection("carts").createIndex({ userId: 1 }, { unique: true });
});

afterAll(async () => {
  const { default: db } = await import("@/lib/db");
  await db.db().dropDatabase();
  await db.close();
});
