import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import db from "@/lib/db";
import {
  AccountDeletionBlocked,
  DELETED_NAME,
  deleteAccount,
  deletionBlockers,
  exportAccount,
  withoutName,
} from "@/lib/account-data";

const ME = new ObjectId();
const OTHER = new ObjectId();
const me = ME.toString();
const other = OTHER.toString();
const c = (name: string) => db.db().collection(name);

async function seed() {
  await c("users").insertMany([
    { _id: ME, name: "Zara", email: "zara@example.test", role: "admin" },
    { _id: OTHER, name: "Milo", email: "milo@example.test" },
  ]);
  await c("sessions").insertMany([
    { userId: ME, token: "secret" },
    { userId: OTHER, token: "autre" },
  ]);
  await c("accounts").insertOne({ userId: ME, accessToken: "secret" });
  // Un identifiant en texte, l'autre en ObjectId : les deux existent en base.
  await c("inventoryItems").insertMany([
    { userId: me, name: "Laranite" },
    { userId: other, name: "Gold" },
  ]);
  await c("notes").insertMany([
    { userId: ME, content: "à moi" },
    { userId: OTHER, content: "à lui" },
  ]);
  await c("gameLocations").insertMany([
    { slug: "public", name: "Lorville" },
    { slug: "cache", name: "Cache", privacy: { ownerId: me } },
  ]);
  await c("friendships").insertOne({ users: [ME, OTHER] });
  await c("parcels").insertMany([
    { senderId: me, senderName: "Zara", status: "pending", code: "A" },
    { senderId: other, senderName: "Milo", recipientId: me, recipientName: "Zara", status: "delivered", code: "B" },
  ]);
  await c("shopOrders").insertOne({
    id: "o1",
    userId: ME,
    userName: "Zara",
    status: "DELIVERED",
    shopId: "lui",
    timeline: [
      { authorName: "Zara", body: "Bonjour" },
      { authorName: "Milo", body: "Livré" },
    ],
  });
  await c("contributions").insertMany([
    { userId: ME, userName: "Zara", status: "published", target: { name: "Lorville" } },
    { userId: OTHER, userName: "Milo", review: { by: ME, byName: "Zara" } },
  ]);
  await c("organizations").insertOne({
    _id: "org" as unknown as ObjectId,
    name: "Orga",
    members: [
      { userId: ME, editor: true },
      { userId: OTHER, editor: true },
    ],
  });
}

describe("export du compte", () => {
  it("rend ses données, sans celles des autres ni les secrets", async () => {
    await seed();
    const text = JSON.stringify(await exportAccount(me));
    for (const expected of ["Laranite", "à moi", "zara@example.test", "Cache", "Orga"]) {
      expect(text).toContain(expected);
    }
    for (const absent of ["secret", "Gold", "à lui", "milo@example.test", "admin"]) {
      expect(text).not.toContain(absent);
    }
  });
});

describe("suppression du compte", () => {
  it("efface ce qui est privé et retire son nom du reste", async () => {
    await seed();
    await deleteAccount(me);

    expect(await c("users").distinct("name")).toEqual(["Milo"]);
    expect(await c("sessions").distinct("token")).toEqual(["autre"]);
    expect(await c("accounts").countDocuments()).toBe(0);
    expect(await c("inventoryItems").distinct("name")).toEqual(["Gold"]);
    expect(await c("notes").distinct("content")).toEqual(["à lui"]);
    expect(await c("gameLocations").distinct("slug")).toEqual(["public"]);
    expect(await c("friendships").countDocuments()).toBe(0);

    const org = await c("organizations").findOne({ name: "Orga" });
    expect(org?.members).toHaveLength(1);

    const [sent, received] = await c("parcels").find().sort({ code: 1 }).toArray();
    expect(sent).toMatchObject({ status: "cancelled", senderName: DELETED_NAME });
    expect(received).toMatchObject({ senderName: "Milo", recipientName: DELETED_NAME });

    const order = await c("shopOrders").findOne({ id: "o1" });
    expect(order).toMatchObject({
      userName: DELETED_NAME,
      timeline: [
        { authorName: DELETED_NAME, body: "Bonjour" },
        { authorName: "Milo", body: "Livré" },
      ],
    });
    const contributions = await c("contributions").find().toArray();
    expect(contributions[0]).toMatchObject({ userName: DELETED_NAME, target: { name: "Lorville" } });
    expect(contributions[1]).toMatchObject({ userName: "Milo", review: { byName: DELETED_NAME } });
  });

  it("supprime son magasin et ses annonces, et passe la main s'il y a un autre vendeur", async () => {
    await seed();
    await c("shops").insertMany([
      { id: "seul", ownerId: ME, sellers: [ME] },
      { id: "deux", ownerId: ME, sellers: [ME, OTHER] },
    ]);
    await c("shopItems").insertMany([
      { id: "1", shopId: "seul" },
      { id: "2", shopId: "deux" },
    ]);
    await deleteAccount(me);
    const [shop, ...rest] = await c("shops").find().toArray();
    expect(rest).toHaveLength(0);
    expect(shop).toMatchObject({ id: "deux", ownerId: OTHER, sellers: [OTHER] });
    expect(await c("shopItems").distinct("id")).toEqual(["2"]);
  });

  it("refuse tant qu'une commande est en cours ou qu'une organisation n'a que lui", async () => {
    await seed();
    await c("shops").insertOne({ id: "seul", ownerId: ME, sellers: [ME] });
    await c("shopOrders").insertOne({ id: "o2", userId: OTHER, shopId: "seul", status: "PENDING" });
    await c("organizations").updateOne({ name: "Orga" }, { $set: { "members.1.editor": false } });

    expect(await deletionBlockers(me)).toEqual([
      { kind: "orders", count: 1 },
      { kind: "organization", name: "Orga" },
    ]);
    await expect(deleteAccount(me)).rejects.toBeInstanceOf(AccountDeletionBlocked);
    expect(await c("users").countDocuments()).toBe(2);
    expect(await c("notes").countDocuments()).toBe(2);
  });
});

it("ne touche pas aux noms des choses ni des autres", () => {
  expect(
    withoutName(
      {
        _id: ME,
        name: "Laranite",
        userId: OTHER,
        userName: "Zara",
        createdBy: { id: ME, name: "Zara", at: new Date(0) },
        items: [{ itemName: "Zara", locationName: "Zara" }],
      },
      me,
    ),
  ).toEqual({
    _id: ME,
    name: "Laranite",
    userId: OTHER,
    userName: "Zara",
    createdBy: { id: ME, name: DELETED_NAME, at: new Date(0) },
    items: [{ itemName: "Zara", locationName: "Zara" }],
  });
});
