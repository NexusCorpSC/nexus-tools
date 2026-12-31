import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { MapPinIcon } from "@heroicons/react/24/outline";
import { CalendarClock } from "lucide-react";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getMeetingHandles, HANDLE_VISIBLE } from "@/lib/order-meeting";
import {
  availableActions,
  OPEN_STATUSES,
  orderReference,
  type OrderRole,
  type OrderStatus,
  type ShopOrder,
} from "@/lib/shop-orders";
import {
  GLASS_CARD,
  IconTile,
  MUTED,
  OrderStatusBadge,
  TEXT_BOX,
} from "@/app/shopping/ui";
import {
  CopyHandle,
  LocalDateTime,
  MeetingEditor,
} from "@/app/shopping/meeting";
import { OrderControls } from "@/app/shopping/order-controls";
import { cn } from "@/lib/utils";

/** La place de chaque état sur la barre d'étapes. */
const STEP_OF: Record<OrderStatus, number> = {
  PENDING: 0,
  QUOTED: 1,
  CONFIRMED: 2,
  ACCEPTED: 2,
  READY: 3,
  DELIVERED: 4,
  REFUSED: -1,
  CANCELLED: -1,
};

/** Celui qui regarde la commande, pour son propre pseudo RSI. */
async function viewerId() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id;
}

/**
 * Une commande vue par l'acheteur ou par le magasin : étapes, contenu, lieu
 * de remise, puis le fil des messages, devis et changements d'état.
 */
export async function OrderView({
  order,
  role,
  shop,
}: {
  order: ShopOrder;
  role: OrderRole;
  shop: { id: string; name: string } | null;
}) {
  const t = await getTranslations("Orders");
  const format = await getFormatter();

  // Une demande sur mesure passe par un devis ; un achat direct le saute.
  const steps = order.kind === "DIRECT" ? [0, 2, 3, 4] : [0, 1, 2, 3, 4];
  const current = STEP_OF[order.status];
  const closed = current < 0;
  const open = OPEN_STATUSES.includes(order.status);
  const showHandles = HANDLE_VISIBLE.includes(order.status);
  const handles = await getMeetingHandles(order, role, await viewerId());
  const title =
    order.lines.length === 1
      ? `${order.lines[0].quantity} × ${order.lines[0].name}`
      : order.kind === "DIRECT"
        ? t("titleDirect")
        : t("titleCustom");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-2xl font-bold tracking-tight text-nexus-fg">
            {title}
            <span className="rounded-md border border-nexus-accent/25 bg-nexus-accent/8 px-2 py-0.5 font-mono text-sm font-semibold text-nexus-bright">
              {t("number", { number: orderReference(order) })}
            </span>
          </h1>
          <p className={cn("text-sm", MUTED)}>
            {role === "buyer" && shop ? (
              <>
                <Link
                  href={`/shops/${shop.id}`}
                  className="text-nexus-bright hover:underline"
                >
                  {shop.name}
                </Link>
                {" · "}
              </>
            ) : (
              <>{t("from", { name: order.userName })} · </>
            )}
            {format.dateTime(new Date(order.createdAt), {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <OrderStatusBadge
            status={order.status}
            label={t(`status.${order.status}`)}
          />
          <p className="text-sm text-nexus-fg">
            <span className={MUTED}>{t("nextStep")} </span>
            {t(`next.${role}.${order.status}`)}
          </p>
        </div>
      </div>

      <ol
        className={cn("flex gap-1.5", closed && "opacity-40")}
        aria-label={t("progress")}
      >
        {steps.map((step) => {
          const done = !closed && current >= step;
          return (
            <li
              key={step}
              className={cn(
                "flex flex-1 flex-col gap-1.5 text-xs",
                done ? "text-nexus-fg" : MUTED,
              )}
              aria-current={!closed && current === step ? "step" : undefined}
            >
              <span
                className={cn(
                  "h-1 rounded-full",
                  done ? "bg-emerald-300/80" : "bg-nexus-accent/20",
                )}
              />
              {t(`steps.${step}`)}
            </li>
          );
        })}
      </ol>

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="min-w-0 space-y-4 lg:order-1">
          <ol className="space-y-3" aria-label={t("thread")}>
            {order.timeline.map((entry) => {
              const mine = entry.role === role;
              if (entry.kind === "meeting") {
                const name = entry.authorName || t(`roles.${entry.role}`);
                const set = entry.meeting?.at || entry.meeting?.spot;
                return (
                  <li
                    key={entry.id}
                    className={cn("text-center text-xs", MUTED)}
                  >
                    {set
                      ? t("meeting.changed", { name })
                      : t("meeting.cleared", { name })}
                    {entry.meeting?.at && (
                      <>
                        {" : "}
                        <span className="text-nexus-fg">
                          <LocalDateTime iso={entry.meeting.at} />
                        </span>
                      </>
                    )}
                    {entry.meeting?.spot && ` · ${entry.meeting.spot}`}
                  </li>
                );
              }
              if (entry.kind === "status") {
                return (
                  <li
                    key={entry.id}
                    className={cn("text-center text-xs", MUTED)}
                  >
                    {t(`events.${entry.status}`, {
                      name: entry.authorName || t(`roles.${entry.role}`),
                    })}
                    {" · "}
                    {format.dateTime(new Date(entry.at), {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </li>
                );
              }
              return (
                <li
                  key={entry.id}
                  className={cn(
                    "max-w-[85%] space-y-1",
                    mine ? "ml-auto" : "mr-auto",
                  )}
                >
                  <p className={cn("text-xs", MUTED)}>
                    {entry.authorName || t(`roles.${entry.role}`)}
                    {" · "}
                    {format.dateTime(new Date(entry.at), {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </p>
                  <div
                    className={cn(
                      TEXT_BOX,
                      mine && "bg-nexus-bright/8",
                      entry.kind === "quote" && "border-sky-300/40",
                    )}
                  >
                    {entry.kind === "quote" && entry.quote !== undefined && (
                      <p className="mb-1 font-mono font-semibold text-sky-200">
                        {t("quoteOf", {
                          amount: format.number(entry.quote),
                        })}
                      </p>
                    )}
                    {entry.body}
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="sticky bottom-0 z-10 -mx-4 bg-nexus-bg/95 px-4 pb-3 backdrop-blur-sm lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:pb-0 lg:backdrop-blur-none">
            <OrderControls
              orderId={order.id}
              role={role}
              actions={availableActions(order, role)}
              kind={order.kind}
            />
          </div>
        </div>

        <aside className="order-first space-y-3 lg:order-2">
          {(order.pickup ||
            order.meeting ||
            showHandles ||
            (!handles.own && open) ||
            (open && role === "seller")) && (
            <section
              aria-labelledby="meeting-title"
              className={cn(GLASS_CARD, "space-y-3 p-4 text-sm")}
            >
              <div className="flex items-center gap-2.5">
                <IconTile icon={CalendarClock} className="size-8" />
                <h2 id="meeting-title" className="font-semibold text-nexus-fg">
                  {t("meeting.title")}
                </h2>
              </div>
              <p className="text-base font-semibold text-nexus-bright">
                {order.meeting?.at ? (
                  <LocalDateTime iso={order.meeting.at} />
                ) : (
                  <span className={cn("text-sm font-normal", MUTED)}>
                    {t("meeting.noTime")}
                  </span>
                )}
              </p>
              {order.pickup && (
                <p className="flex items-start gap-1.5">
                  <MapPinIcon
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-nexus-accent"
                  />
                  <span>
                    {order.pickup.name}
                    {order.pickup.system && (
                      <span className={MUTED}> · {order.pickup.system}</span>
                    )}
                    {order.meeting?.spot && (
                      <span className="block text-nexus-fg">
                        {order.meeting.spot}
                      </span>
                    )}
                    {order.pickup.proposed && (
                      <span className={cn("block text-xs", MUTED)}>
                        {t("pickupProposed")}
                      </span>
                    )}
                  </span>
                </p>
              )}
              {!order.pickup && order.meeting?.spot && (
                <p>{order.meeting.spot}</p>
              )}
              {showHandles && (
                <div className="space-y-1.5 border-t border-nexus-accent/15 pt-3">
                  {handles.others.length > 0 ? (
                    <>
                      <p className={cn("text-xs", MUTED)}>
                        {t(`meeting.addContact.${role}`)}
                      </p>
                      {handles.others.map((handle) => (
                        <CopyHandle key={handle} handle={handle} />
                      ))}
                      <p className={cn("text-[11px]", MUTED)}>
                        {t("meeting.unverified")}
                      </p>
                    </>
                  ) : (
                    <p className={cn("text-xs", MUTED)}>
                      {t(`meeting.noHandle.${role}`)}
                    </p>
                  )}
                </div>
              )}
              {!handles.own && open && (
                <p className={cn("text-xs", MUTED)}>
                  {t("meeting.ownHandleMissing")}{" "}
                  <Link
                    href="/profile"
                    className="font-semibold text-nexus-bright hover:underline"
                  >
                    {t("meeting.profileLink")}
                  </Link>
                </p>
              )}
              {open && role === "seller" && (
                <MeetingEditor
                  orderId={order.id}
                  at={order.meeting?.at}
                  spot={order.meeting?.spot}
                />
              )}
            </section>
          )}
          {order.lines.length > 0 && (
            <div className="space-y-2 rounded-xl border border-nexus-accent/15 bg-nexus-bg/50 p-4 text-sm">
              <h2 className="font-semibold">{t("contents")}</h2>
              <ul className="space-y-1">
                {order.lines.map((line) => (
                  <li
                    key={line.listingId}
                    className="flex justify-between gap-2"
                  >
                    <Link
                      href={`/shopping/i/${line.listingId}`}
                      className="min-w-0 truncate text-nexus-bright hover:underline"
                    >
                      {line.quantity} × {line.name}
                    </Link>
                    <span className="shrink-0 font-mono">
                      {format.number(line.unitPrice * line.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {order.total !== undefined && (
            <div className="flex items-baseline justify-between rounded-xl border border-nexus-accent/15 bg-nexus-bg/50 p-4 text-sm">
              <span className="font-semibold">{t("total")}</span>
              <span className="font-mono text-lg font-bold text-nexus-tint-92">
                {format.number(order.total)} aUEC
              </span>
            </div>
          )}
          <p className={cn("text-xs", MUTED)}>{t("paymentNote")}</p>
        </aside>
      </div>
    </div>
  );
}
