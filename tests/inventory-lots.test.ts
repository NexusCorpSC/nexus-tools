import { describe, expect, it } from "vitest";
import db from "@/lib/db";
import {
  adjustLot,
  craftFromLots,
  operateOnLots,
  takeFromLot,
} from "@/lib/inventory-lots";
import { addLot, getLot, SELLER } from "./fixtures";

const allLots = () => db.db().collection("inventoryItems").find().toArray();

describe("quantités d'un lot", () => {
  it("additionne des retraits simultanés au lieu de les écraser", async () => {
    const id = await addLot({ quantity: 10 });
    await Promise.all([1, 1, 1, 1, 1].map((n) => takeFromLot(SELLER, id, n)));
    expect((await getLot(id))?.quantity).toBe(5);
  });

  it("additionne ajouts et retraits simultanés", async () => {
    const id = await addLot({ quantity: 10 });
    await Promise.all([
      adjustLot(SELLER, id, 5),
      adjustLot(SELLER, id, -3),
      operateOnLots(SELLER, [{ itemId: id, quantity: 2 }], { type: "delete" }),
    ]);
    expect((await getLot(id))?.quantity).toBe(10);
  });

  it("refuse de passer sous zéro et laisse le lot intact", async () => {
    const id = await addLot({ quantity: 2 });
    expect(await adjustLot(SELLER, id, -3)).toBeNull();
    expect((await getLot(id))?.quantity).toBe(2);
  });

  it("retire un lot vidé, sans reste d'arrondi", async () => {
    const id = await addLot({ quantity: 0.3 });
    await takeFromLot(SELLER, id, 0.1);
    expect((await getLot(id))?.quantity).toBe(0.2);
    await takeFromLot(SELLER, id, 0.2);
    expect(await getLot(id)).toBeNull();
  });

  it("ne touche pas au lot d'un autre", async () => {
    const id = await addLot({ userId: "autre" });
    await takeFromLot(SELLER, id, 1);
    await operateOnLots(SELLER, [{ itemId: id, quantity: 10 }], {
      type: "move",
      locationId: "b",
    });
    expect(await getLot(id)).toMatchObject({ quantity: 10, locationId: "a" });
  });
});

describe("déplacer un paquet", () => {
  it("garde le même lot quand il part en entier", async () => {
    const id = await addLot({ quantity: 10 });
    await operateOnLots(SELLER, [{ itemId: id, quantity: 10 }], {
      type: "move",
      locationId: "b",
    });
    expect(await getLot(id)).toMatchObject({
      quantity: 10,
      locationId: "b",
      orgVisible: true,
    });
    expect(await allLots()).toHaveLength(1);
  });

  it("sépare une partie sans perdre le partage avec l'organisation", async () => {
    const id = await addLot({ quantity: 10, quality: 700, unit: "SCU" });
    await operateOnLots(SELLER, [{ itemId: id, quantity: 4 }], {
      type: "move",
      locationId: "b",
    });
    expect(await getLot(id)).toMatchObject({ quantity: 6, locationId: "a" });
    const moved = (await allLots()).find((lot) => lot.locationId === "b");
    expect(moved).toMatchObject({
      quantity: 4,
      quality: 700,
      unit: "SCU",
      orgVisible: true,
    });
  });
});

describe("fabriquer", () => {
  it("consomme les composants et range l'objet", async () => {
    const id = await addLot({ quantity: 10 });
    await craftFromLots(SELLER, [{ itemId: id, quantity: 4 }], {
      name: "Arme",
      quantity: 1,
      locationId: "b",
    });
    expect((await getLot(id))?.quantity).toBe(6);
    expect((await allLots()).some((lot) => lot.name === "Arme")).toBe(true);
  });
});
