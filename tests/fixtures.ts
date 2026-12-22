import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import db from "@/lib/db";
import type { ShopItemDbModel } from "@/lib/shop-items";

export const SELLER = new ObjectId().toString();
export const BUYER = { id: new ObjectId(), name: "Acheteur" };

export async function addLot(fields: Record<string, unknown> = {}) {
  const _id = new ObjectId();
  await db
    .db()
    .collection("inventoryItems")
    .insertOne({
      _id,
      name: "Quantanium",
      quantity: 10,
      locationId: "a",
      userId: SELLER,
      orgVisible: true,
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...fields,
    });
  return _id.toString();
}

export const getLot = (id: string) =>
  db
    .db()
    .collection("inventoryItems")
    .findOne({ _id: new ObjectId(id) });

export async function addShop() {
  const id = randomUUID();
  await db
    .db()
    .collection("shops")
    .insertOne({ id, name: "Magasin", sellers: [new ObjectId(SELLER)] });
  return id;
}

export async function addListing(
  shopId: string,
  fields: Record<string, unknown> = {},
) {
  const id = randomUUID();
  await db
    .db()
    .collection("shopItems")
    .insertOne({
      id,
      shopId,
      name: "Quantanium",
      type: "OBJECT",
      description: "",
      image: "",
      price: 100,
      stock: 0,
      location: { id: "a", name: "Lorville" },
      createdAt: "2026-01-01T00:00:00.000Z",
      ...fields,
    });
  return id;
}

export const getListing = (id: string) =>
  db.db().collection<ShopItemDbModel>("shopItems").findOne({ id });
