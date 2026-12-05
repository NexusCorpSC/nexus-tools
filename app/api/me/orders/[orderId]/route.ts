import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ObjectId } from "mongodb";
import { auth } from "@/lib/auth";
import { appOrderRole, getAppOrderDetail } from "@/lib/app-orders";
import { MAX_ORDER_MESSAGE } from "@/lib/marketplace-purchase";
import {
  addOrderMessage,
  getOrderById,
  type OrderAction,
  type ShopOrder,
  setOrderMeeting,
  transitionOrder,
} from "@/lib/shop-orders";

type Params = { params: Promise<{ orderId: string }> };

const ACTIONS: OrderAction[] = [
  "confirm",
  "quote",
  "accept",
  "decline",
  "refuse",
  "cancel",
  "ready",
  "deliver",
];
const MAX_MEETING_SPOT = 120;

async function requireUser() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
}

function revalidateOrder(order: ShopOrder) {
  revalidatePath(`/shopping/my-orders/${order.id}`);
  revalidatePath("/shopping/my-orders");
  revalidatePath(`/shops/${order.shopId}/bo/orders/${order.id}`);
  revalidatePath(`/shops/${order.shopId}/bo/orders`);
}

/**
 * GET /api/me/orders/:orderId
 * Une commande du lecteur, vue de son côté (acheteur ou magasin) : fil,
 * étapes, rendez-vous, pseudo RSI de l'autre partie et gestes possibles.
 */
export async function GET(_request: Request, { params }: Params) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { orderId } = await params;
  const detail = await getAppOrderDetail(new ObjectId(user.id), orderId);
  if (!detail) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }
  return NextResponse.json(detail);
}

/**
 * POST /api/me/orders/:orderId
 * Agir sur une commande depuis l'app, avec les mêmes règles que le site :
 * - `{ type: "message", body }` écrit dans le fil ;
 * - `{ type: "action", action, message?, quote? }` confirme, chiffre,
 *   accepte, refuse, annule, prépare ou remet ;
 * - `{ type: "meeting", at?, spot? }` fixe le rendez-vous (magasin seul).
 * Répond par la commande à jour, ou `{ error }` avec un code 4xx.
 */
export async function POST(request: Request, { params }: Params) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { orderId } = await params;
  const userId = new ObjectId(user.id);
  const order = await getOrderById(orderId);
  const role = order ? await appOrderRole(order, userId) : null;
  if (!order || !role) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }
  const authorName = user.name || user.email || "?";
  const text = (value: unknown) =>
    typeof value === "string"
      ? value.trim().slice(0, MAX_ORDER_MESSAGE) || undefined
      : undefined;

  if (body.type === "message") {
    const message = text(body.body);
    if (!message) {
      return NextResponse.json({ error: "MESSAGE_REQUIRED" }, { status: 400 });
    }
    await addOrderMessage(orderId, role, authorName, message);
  } else if (body.type === "action") {
    const action = ACTIONS.find((entry) => entry === body.action);
    if (!action) {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }
    const quote =
      typeof body.quote === "number" && Number.isFinite(body.quote)
        ? body.quote
        : undefined;
    const result = await transitionOrder(orderId, action, {
      role,
      authorName,
      message: text(body.message),
      quote,
    });
    if (result.error) {
      return NextResponse.json({ error: result.error }, { status: 409 });
    }
    for (const line of order.lines) {
      revalidatePath(`/shopping/i/${line.listingId}`);
    }
  } else if (body.type === "meeting") {
    if (role !== "seller") {
      return NextResponse.json({ error: "NOT_ALLOWED" }, { status: 403 });
    }
    let at: string | undefined;
    if (typeof body.at === "string" && body.at) {
      const time = Date.parse(body.at);
      if (!Number.isFinite(time)) {
        return NextResponse.json({ error: "INVALID_DATE" }, { status: 400 });
      }
      at = new Date(time).toISOString();
    }
    const spot =
      typeof body.spot === "string"
        ? body.spot.trim().slice(0, MAX_MEETING_SPOT) || undefined
        : undefined;
    if (!(await setOrderMeeting(orderId, { at, spot }))) {
      return NextResponse.json({ error: "CLOSED" }, { status: 409 });
    }
  } else {
    return NextResponse.json({ error: "Invalid type" }, { status: 400 });
  }

  revalidateOrder(order);
  return NextResponse.json(await getAppOrderDetail(userId, orderId));
}
