import { describe, expect, it } from "vitest";
import db from "@/lib/db";
import { addToCart } from "@/lib/cart";
import { checkoutCart, orderListingNow } from "@/lib/marketplace-purchase";
import { createParcel, ParcelError } from "@/lib/parcels";
import {
  getOrderById,
  transitionOrder,
  type OrderAction,
  type OrderRole,
} from "@/lib/shop-orders";
import { linkLot, syncLinkedListings, unlinkLot } from "@/lib/shop-stock";
import {
  addListing,
  addLot,
  addShop,
  BUYER,
  getListing,
  getLot,
  SELLER,
} from "./fixtures";

async function order(listingId: string, quantity: number) {
  const { orderId, error } = await orderListingNow(BUYER, {
    listingId,
    quantity,
  });
  expect(error).toBeUndefined();
  return orderId!;
}

const act = (id: string, action: OrderAction, role: OrderRole = "seller") =>
  transitionOrder(id, action, { role, authorName: "X" });

const orderCount = () => db.db().collection("shopOrders").countDocuments();

describe("réservations d'un lot", () => {
  it("ne vend pas ce qu'un colis a promis", async () => {
    const lot = await addLot({ quantity: 10 });
    const listing = await addListing(await addShop(), { inventoryItemId: lot });
    await createParcel({ id: SELLER }, [{ itemId: lot, quantity: 7 }]);
    await syncLinkedListings({ id: listing });
    expect((await getListing(listing))?.stock).toBe(3);
  });

  it("ne met pas en colis ce qu'une commande a réservé", async () => {
    const lot = await addLot({ quantity: 10 });
    const listing = await addListing(await addShop(), { inventoryItemId: lot });
    await act(await order(listing, 8), "confirm");
    await expect(
      createParcel({ id: SELLER }, [{ itemId: lot, quantity: 3 }]),
    ).rejects.toThrow(ParcelError);
    await createParcel({ id: SELLER }, [{ itemId: lot, quantity: 2 }]);
  });

  it("partage le stock entre deux magasins, même confirmés ensemble", async () => {
    const lot = await addLot({ quantity: 10 });
    const a = await addListing(await addShop(), { inventoryItemId: lot });
    const b = await addListing(await addShop(), { inventoryItemId: lot });
    const orders = [await order(a, 6), await order(b, 6)];
    const results = await Promise.all(orders.map((id) => act(id, "confirm")));
    expect(results.filter((r) => r.error === "NOT_ENOUGH_STOCK")).toHaveLength(1);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
  });

  it("ne promet pas deux fois le même lot à deux colis simultanés", async () => {
    const lot = await addLot({ quantity: 10 });
    const results = await Promise.allSettled(
      [6, 6].map((quantity) =>
        createParcel({ id: SELLER }, [{ itemId: lot, quantity }]),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("cycle d'une commande", () => {
  it("ne laisse rien de réservé quand refus et confirmation se croisent", async () => {
    for (let round = 0; round < 10; round++) {
      const listing = await addListing(await addShop(), { stock: 5 });
      const id = await order(listing, 5);
      await Promise.all([act(id, "confirm"), act(id, "cancel", "buyer")]);
      const status = (await getOrderById(id))?.status;
      expect(status).toBe("CANCELLED");
      expect((await getListing(listing))?.reserved ?? 0).toBe(0);
    }
  });

  it("remet une commande une seule fois et vide le lot d'autant", async () => {
    const lot = await addLot({ quantity: 10 });
    const listing = await addListing(await addShop(), { inventoryItemId: lot });
    const id = await order(listing, 4);
    await act(id, "confirm");
    await Promise.all([act(id, "deliver"), act(id, "deliver")]);
    expect((await getLot(lot))?.quantity).toBe(6);
    expect(await getListing(listing)).toMatchObject({ stock: 6, reserved: 0 });
  });

  it("annule tout si une ligne manque de stock", async () => {
    const shop = await addShop();
    const a = await addListing(shop, { stock: 5 });
    const b = await addListing(shop, { stock: 5 });
    await addToCart(BUYER.id, a, 5);
    await addToCart(BUYER.id, b, 5);
    await checkoutCart(BUYER, [{ shopId: shop }]);
    await db.db().collection("shopItems").updateOne({ id: b }, { $set: { stock: 1 } });
    const placed = await db.db().collection("shopOrders").findOne();
    expect(await act(placed!.id, "confirm")).toEqual({ error: "NOT_ENOUGH_STOCK" });
    expect((await getListing(a))?.reserved ?? 0).toBe(0);
    expect((await getOrderById(placed!.id))?.status).toBe("PENDING");
  });
});

describe("lien entre une annonce et un lot", () => {
  it("ne change pas tant qu'une commande a réservé", async () => {
    const lot = await addLot({ quantity: 10 });
    const linked = await addListing(await addShop(), { inventoryItemId: lot });
    const sold = await order(linked, 8);
    await act(sold, "confirm");
    const by = { byName: "X" };
    expect(await unlinkLot((await getListing(linked))!, by)).toEqual({ error: "RESERVED" });
    const other = await addLot();
    expect(
      await linkLot((await getListing(linked))!, other, { userId: SELLER, ...by }),
    ).toEqual({ error: "RESERVED" });
    expect((await getListing(linked))?.inventoryItemId).toBe(lot);

    await act(sold, "cancel", "buyer");
    expect(await unlinkLot((await getListing(linked))!, by)).toEqual({});
  });
});

describe("acheter", () => {
  it("ne commande pas à un autre prix que celui affiché", async () => {
    const shop = await addShop();
    const listing = await addListing(shop, { stock: 5, price: 120 });
    const direct = await orderListingNow(BUYER, {
      listingId: listing,
      quantity: 1,
      expectedPrice: 100,
    });
    expect(direct.error).toBe("PRICE_CHANGED");
    await addToCart(BUYER.id, listing, 2);
    const cart = await checkoutCart(BUYER, [
      { shopId: shop, expectedSubtotal: 200 },
    ]);
    expect(cart.error).toBe("PRICE_CHANGED");
    expect(await orderCount()).toBe(0);
  });

  it("ne valide un panier qu'une fois sur un double clic", async () => {
    const shops = [await addShop(), await addShop()];
    for (const shop of shops) {
      await addToCart(BUYER.id, await addListing(shop, { stock: 5 }), 1);
    }
    const choices = shops.map((shopId) => ({ shopId }));
    const results = await Promise.all([
      checkoutCart(BUYER, choices),
      checkoutCart(BUYER, choices),
    ]);
    expect(results.filter((r) => r.checkoutId)).toHaveLength(1);
    expect(await orderCount()).toBe(2);
  });
});
