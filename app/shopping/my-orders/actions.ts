"use server";

import { assertText } from "@/lib/action-args";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { placeOrder } from "@/lib/shop-orders";
import { getShop } from "@/lib/shop-items";
import { ObjectId } from "bson";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

async function getAuthSession() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) {
    throw new Error("NOT_AUTHENTICATED");
  }
  return session;
}

export async function placeOrderAction(
  shopId: string,
  _prev: { error?: string } | null,
  formData: FormData,
): Promise<{ error?: string }> {
  const session = await getAuthSession();
  assertText(shopId, 200);

  const message = String(formData.get("message") ?? "").trim();
  if (!message) {
    return { error: "MESSAGE_REQUIRED" };
  }
  // Un magasin masqué par la modération ne reçoit plus de demandes.
  const shop = await getShop(shopId);
  if (!shop || shop.reportHidden) return { error: "SHOP_UNAVAILABLE" };

  const orderId = await placeOrder(
    shopId,
    new ObjectId(session.user.id),
    session.user.name ?? session.user.email ?? "Unknown",
    message,
  );

  revalidatePath(`/shops/${shopId}/bo/orders`);
  revalidatePath("/shopping/my-orders");
  redirect(`/shopping/my-orders/${orderId}`);
}
