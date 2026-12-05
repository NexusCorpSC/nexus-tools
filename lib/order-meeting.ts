import "server-only";

import { ObjectId } from "bson";
import db from "@/lib/db";
import { getRsiHandles } from "@/lib/rsi-handle";
import type { OrderRole, OrderStatus, ShopOrder } from "@/lib/shop-orders";

/** Les états où l'autre partie voit le pseudo RSI : la commande tient. */
export const HANDLE_VISIBLE: OrderStatus[] = [
  "CONFIRMED",
  "ACCEPTED",
  "READY",
  "DELIVERED",
];

/**
 * Les pseudos RSI utiles au rendez-vous : ceux de l'autre partie (l'acheteur
 * pour le magasin, les vendeurs du magasin pour l'acheteur), vides tant que
 * la commande n'est pas confirmée, et celui de celui qui regarde.
 */
export async function getMeetingHandles(
  order: ShopOrder,
  role: OrderRole,
  viewerId?: string,
): Promise<{ others: string[]; own: string | null }> {
  const shop = await db
    .db()
    .collection("shops")
    .findOne({ id: order.shopId }, { projection: { sellers: 1, ownerId: 1 } });
  const sellerIds: ObjectId[] = [
    ...(shop?.sellers ?? []),
    ...(shop?.ownerId ? [shop.ownerId] : []),
  ];
  const ids = [new ObjectId(order.userId), ...sellerIds];
  if (viewerId) ids.push(new ObjectId(viewerId));
  const handles = await getRsiHandles(ids);
  const others = HANDLE_VISIBLE.includes(order.status)
    ? role === "buyer"
      ? sellerIds.map((id) => handles.get(id.toString()))
      : [handles.get(order.userId)]
    : [];
  return {
    others: [...new Set(others.filter((handle): handle is string => !!handle))],
    own: viewerId ? (handles.get(viewerId) ?? null) : null,
  };
}
