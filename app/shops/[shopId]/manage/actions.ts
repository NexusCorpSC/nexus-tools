"use server";

import { assertText } from "@/lib/action-args";
import db from "@/lib/db";
import { ShopDbModel } from "@/lib/shop-items";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { ObjectId } from "bson";
import { revalidatePath } from "next/cache";
import {
  checkLogo,
  checkShopFields,
  cleanShopName,
  searchUsersByName,
  uploadShopLogo,
  type UserMatch,
} from "@/lib/shops";

/**
 * Le magasin, si celui qui agit en est vendeur. Les écritures qui suivent
 * visent l'identifiant du magasin trouvé ici, jamais l'argument reçu : un
 * argument forgé ne peut donc pas viser un autre magasin que celui contrôlé.
 */
async function requireSellerShop(shopId: unknown) {
  assertText(shopId, 200);
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) throw new Error("Not authenticated");

  const shop = await db
    .db()
    .collection<ShopDbModel>("shops")
    .findOne({ id: shopId, sellers: new ObjectId(session.user.id) });

  if (!shop) throw new Error("Not authorized");
  return { shop, userId: session.user.id };
}

export async function addSeller(
  shopId: string,
  userId: string,
): Promise<{ success: boolean; message?: string }> {
  try {
    const { shop } = await requireSellerShop(shopId);

    if (typeof userId !== "string" || !ObjectId.isValid(userId)) {
      return { success: false, message: "invalidUserId" };
    }
    const userObjectId = new ObjectId(userId);

    const user = await db
      .db()
      .collection("users")
      .findOne({ _id: userObjectId });

    if (!user) {
      return { success: false, message: "userNotFound" };
    }

    if (shop.sellers?.some((s) => s.equals(userObjectId))) {
      return { success: false, message: "alreadySeller" };
    }

    await db
      .db()
      .collection<ShopDbModel>("shops")
      .updateOne({ id: shop.id }, { $addToSet: { sellers: userObjectId } });

    revalidatePath(`/shops/${shop.id}/bo/sellers`);
    return { success: true };
  } catch (e) {
    console.error(e);
    return { success: false, message: "error" };
  }
}

/** Le nom, la description et le logo du magasin. */
export async function updateShopInfo(
  shopId: string,
  formData: FormData,
): Promise<{ success: boolean; message?: string }> {
  try {
    const { shop } = await requireSellerShop(shopId);

    const name = cleanShopName(String(formData.get("name") ?? ""));
    const description = String(formData.get("description") ?? "").trim();
    const invalid = await checkShopFields(name, description, shop.id);
    if (invalid) return { success: false, message: invalid };

    const logo = checkLogo(formData.get("logo"));
    if (logo === "invalid") return { success: false, message: "LOGO_INVALID" };

    const set: Partial<ShopDbModel> = { name, description };
    if (logo) set.logo = await uploadShopLogo(shop.id, logo);
    const removeLogo = formData.get("removeLogo") === "1" && !logo;

    await db
      .db()
      .collection<ShopDbModel>("shops")
      .updateOne(
        { id: shop.id },
        { $set: set, ...(removeLogo && { $unset: { logo: "" } }) },
      );

    revalidatePath(`/shops/${shop.id}`, "layout");
    revalidatePath("/shopping");
    return { success: true };
  } catch (e) {
    console.error(e);
    return { success: false, message: "error" };
  }
}

/** Les joueurs à qui ouvrir le magasin, cherchés par leur pseudo. */
export async function searchSellerCandidates(
  shopId: string,
  query: string,
): Promise<UserMatch[]> {
  const { shop } = await requireSellerShop(shopId);
  assertText(query);
  return searchUsersByName(query.slice(0, 60), shop.sellers ?? []);
}

export async function removeSeller(
  shopId: string,
  sellerId: string,
): Promise<{ success: boolean; message?: string }> {
  try {
    const { shop, userId } = await requireSellerShop(shopId);

    if (typeof sellerId !== "string" || !ObjectId.isValid(sellerId)) {
      return { success: false, message: "invalidUserId" };
    }
    // Cannot remove yourself
    if (sellerId === userId) {
      return { success: false, message: "cannotRemoveSelf" };
    }

    const sellerObjectId = new ObjectId(sellerId);
    // Le propriétaire reste vendeur de son magasin.
    if (shop.ownerId?.equals(sellerObjectId)) {
      return { success: false, message: "cannotRemoveOwner" };
    }

    await db
      .db()
      .collection<ShopDbModel>("shops")
      .updateOne({ id: shop.id }, { $pull: { sellers: sellerObjectId } });

    revalidatePath(`/shops/${shop.id}/bo/sellers`);
    return { success: true };
  } catch (e) {
    console.error(e);
    return { success: false, message: "error" };
  }
}
