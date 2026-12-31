import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ObjectId } from "bson";
import { getFormatter, getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { ContractError, getContractDetail } from "@/lib/job-board";
import { DeclareForm, DeliveryActions, EngagePanel, OwnerActions, SlotButton } from "../actions";
import { objectLabel, rewardLabel } from "../contract-card";
import { DeliveryLine } from "../delivery-line";
import {
  ContractProgress,
  Fact,
  KindIcon,
  MUTED,
  PAGE_PANEL,
  Pill,
  PriorityPill,
  qty,
} from "../ui";

export const metadata: Metadata = {
  title: "Contrat du Job Board",
  robots: { index: false, follow: false },
};

const SECTION = "space-y-3 rounded-xl border border-nexus-accent/15 bg-nexus-shade-39 p-4";

export default async function ContractPage({
  params,
}: {
  params: Promise<{ orgId: string; id: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");
  const { orgId, id } = await params;
  const viewerId = session.user.id;
  const t = await getTranslations("JobBoard");
  const format = await getFormatter();
  const detail = await getContractDetail(
    { id: new ObjectId(viewerId), name: session.user.name || "?" },
    id,
  ).catch((error) => {
    if (error instanceof ContractError) return error;
    throw error;
  });
  if (detail instanceof ContractError) {
    if (detail.code === "notFound") notFound();
    return (
      <div className={PAGE_PANEL}>
        <p className={cn("text-sm", MUTED)}>{t("membersOnly")}</p>
      </div>
    );
  }
  const { contract, parts, deliveries } = detail;
  if (contract.orgId !== orgId) notFound();
  const due = contract.dueAt ? new Date(contract.dueAt) : null;
  const slotTime = (iso: string) =>
    format.dateTime(new Date(iso), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div className={PAGE_PANEL}>
      <Link href={`/orgs/${orgId}/job-board`} className={cn("text-sm hover:underline", MUTED)}>
        ← {t("back", { org: contract.orgName })}
      </Link>

      <header className="flex flex-wrap items-start gap-3">
        <KindIcon kind={contract.kind} className="mt-1.5 size-5" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-nexus-ink">{contract.title}</h1>
          <p className={cn("text-sm", MUTED)}>
            {t(`kinds.${contract.kind}`)} · {t(`modes.${contract.mode}`)}
            {contract.recurrence && ` · ${t("recurring", { days: contract.recurrence.periodDays })}`}
            {" · "}
            {t("publishedBy", { name: contract.createdBy.name })}
          </p>
        </div>
        <span className="flex flex-wrap gap-1">
          {contract.priority && <PriorityPill>{t("priority")}</PriorityPill>}
          <Pill kind="contract" status={contract.status}>
            {t(`status.${contract.status}`)}
          </Pill>
        </span>
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <section className={SECTION}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Fact label={t("fields.object")}>{objectLabel(contract, t)}</Fact>
              {contract.kind === "collect" && (
                <Fact label={t("fields.quality")} accent={contract.minQuality !== undefined}>
                  {contract.minQuality !== undefined ? `≥ ${contract.minQuality}` : "—"}
                </Fact>
              )}
              <Fact label={t("fields.reward")} accent={contract.reward.kind !== "none"}>
                {rewardLabel(contract.reward, contract.unit, t, format)}
              </Fact>
              <Fact label={t("fields.merit")}>
                {t("meritPer", { merit: format.number(contract.meritPerUnit) })}
              </Fact>
              <Fact label={t("fields.receiver")}>{contract.receiver.name}</Fact>
              {due && (
                <Fact label={contract.recurrence ? t("fields.renews") : t("fields.due")}>
                  {format.dateTime(due, { dateStyle: "medium", timeStyle: "short" })}
                </Fact>
              )}
              {contract.perPlayerCap !== undefined && (
                <Fact label={t("fields.cap")}>{qty(contract.perPlayerCap, contract.unit)}</Fact>
              )}
              {contract.maxParticipants !== undefined && (
                <Fact label={t("fields.maxParticipants")}>{contract.maxParticipants}</Fact>
              )}
              {contract.mission && (
                <Fact label={t("fields.mission")}>
                  <Link href={`/missions/${contract.mission.id}`} className="hover:underline">
                    {contract.mission.title}
                  </Link>
                </Fact>
              )}
              {contract.place && (
                <Fact label={t("fields.place")}>
                  <Link href={`/lieux/${contract.place.slug}`} className="hover:underline">
                    {contract.place.name}
                  </Link>
                </Fact>
              )}
              {contract.itemSlug && (
                <Fact label={t("fields.item")}>
                  <Link href={`/items/${contract.itemSlug}`} className="hover:underline">
                    {contract.name}
                  </Link>
                </Fact>
              )}
            </div>
            <div className="space-y-1">
              <ContractProgress contract={contract} label={t("progress.label")} />
              <p className="flex flex-wrap gap-x-3 font-mono text-xs text-nexus-soft">
                <span className="text-[#F5C46B]">
                  {t("progress.validated", { value: qty(contract.validated), target: qty(contract.target, contract.unit) })}
                </span>
                <span>{t("progress.pending", { value: qty(contract.pending) })}</span>
                <span>{t("progress.promised", { value: qty(contract.promised) })}</span>
                <span>{t("progress.remaining", { value: qty(contract.remaining, contract.unit) })}</span>
              </p>
            </div>
            {contract.note && <p className="text-sm whitespace-pre-line text-nexus-bright">{contract.note}</p>}
            {contract.status === "FILLED" && <p className="text-xs text-emerald-200">{t("filledHint")}</p>}
          </section>

          {contract.slots && contract.slots.length > 0 && (
            <section className={SECTION}>
              <h2 className="text-sm font-semibold text-nexus-ink">{t("slots.title")}</h2>
              <ul className="divide-y divide-nexus-accent/10">
                {contract.slots.map((slot) => {
                  const mine = slot.takenBy?.id === viewerId;
                  const declared = deliveries.find(
                    (one) =>
                      one.slotId === slot.id &&
                      one.cycle === contract.cycle &&
                      one.status !== "REFUSED" &&
                      one.status !== "WITHDRAWN",
                  );
                  return (
                    <li key={slot.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                      <span className="font-mono text-nexus-ink">
                        {slotTime(slot.start)} → {format.dateTime(new Date(slot.end), { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <span className={mine ? "text-[#F5C46B]" : MUTED}>
                        {slot.takenBy ? slot.takenBy.name : t("slots.free")}
                      </span>
                      {declared && (
                        <Pill kind="delivery" status={declared.status}>
                          {t(`deliveryStatus.${declared.status}`)}
                        </Pill>
                      )}
                      <span className="ml-auto">
                        {!declared && (
                          <SlotButton contract={contract} slotId={slot.id} mine={mine} free={!slot.takenBy} />
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className={SECTION}>
            <h2 className="text-sm font-semibold text-nexus-ink">
              {t("partsTitle", { count: parts.length })}
            </h2>
            {parts.length === 0 ? (
              <p className={cn("text-sm", MUTED)}>{t("nobody")}</p>
            ) : (
              <ul className="divide-y divide-nexus-accent/10">
                {parts.map((part) => (
                  <li key={part.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                    <Image
                      src={part.user.avatar || "/avatar_empty.png"}
                      alt=""
                      width={24}
                      height={24}
                      className="size-6 rounded-full object-cover"
                    />
                    <span className="text-nexus-ink">{part.user.name}</span>
                    <span className="ml-auto font-mono text-xs text-nexus-soft">
                      {t("partLine", {
                        validated: qty(part.validated),
                        pending: qty(part.pending),
                        promised: qty(part.promised),
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={SECTION}>
            <h2 className="text-sm font-semibold text-nexus-ink">{t("deliveriesTitle")}</h2>
            {deliveries.length === 0 ? (
              <p className={cn("text-sm", MUTED)}>{t("noDeliveries")}</p>
            ) : (
              <ul className="divide-y divide-nexus-accent/10">
                {deliveries.map((delivery) => (
                  <li
                    key={delivery.id}
                    id={`livraison-${delivery.id}`}
                    className="flex scroll-mt-24 flex-wrap items-start gap-3 py-2.5 target:bg-[#F5C46B]/8"
                  >
                    <div className="min-w-0 flex-1">
                      <DeliveryLine delivery={delivery} unit={contract.unit} kind={contract.kind} />
                    </div>
                    <DeliveryActions delivery={delivery} contract={contract} viewerId={viewerId} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <section className={SECTION}>
            <h2 className="text-sm font-semibold text-nexus-ink">{t("yourPart")}</h2>
            {contract.myPart && (
              <p className="text-xs text-[#F5C46B]">
                {t("myPart", {
                  validated: qty(contract.myPart.validated),
                  pending: qty(contract.myPart.pending),
                  promised: qty(contract.myPart.promised),
                })}
              </p>
            )}
            {contract.status === "TAKEN" && !contract.myPart?.engaged ? (
              <p className={cn("text-sm", MUTED)}>{t("takenBySomeone")}</p>
            ) : (
              <EngagePanel contract={contract} />
            )}
          </section>
          {(contract.status === "OPEN" || (contract.status === "TAKEN" && contract.myPart?.engaged)) && (
            <section className={SECTION}>
              <h2 className="text-sm font-semibold text-nexus-ink">{t("declare.title")}</h2>
              <DeclareForm detail={detail} />
            </section>
          )}
          {contract.canManage && (
            <section className={SECTION}>
              <h2 className="text-sm font-semibold text-nexus-ink">{t("owner.title")}</h2>
              <OwnerActions contract={contract} />
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
