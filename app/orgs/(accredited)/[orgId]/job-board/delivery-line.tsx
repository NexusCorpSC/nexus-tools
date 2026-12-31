"use client";

import { useFormatter, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { ContractDelivery, ContractKind } from "@/types/job-board";
import { MUTED, Pill, qty } from "./ui";

/**
 * Une livraison en une ou deux lignes : qui, combien, comment, et ce qui aide
 * le validateur (journal du jeu, relevés de patrouille, livraison voisine).
 */
export function DeliveryLine({
  delivery,
  unit,
  kind,
}: {
  delivery: ContractDelivery;
  unit?: string;
  kind: ContractKind;
}) {
  const t = useTranslations("JobBoard");
  const format = useFormatter();
  const proof = delivery.proof;
  return (
    <div className="space-y-1 text-xs">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold text-nexus-ink">{delivery.user.name}</span>
        <span className="font-mono text-nexus-ink">
          {kind === "collect" ? qty(delivery.quantity, unit) : `× ${delivery.quantity}`}
          {delivery.quality !== undefined && ` · Q ${delivery.quality}`}
        </span>
        {kind === "collect" && <span className={MUTED}>{t(`how.${delivery.how}`)}</span>}
        <span className={MUTED}>{format.relativeTime(new Date(delivery.createdAt), new Date())}</span>
        <Pill kind="delivery" status={delivery.status}>
          {t(`deliveryStatus.${delivery.status}`)}
        </Pill>
        {delivery.status === "VALIDATED" && delivery.validatedQuantity !== delivery.quantity && (
          <span className="font-mono text-[#F5C46B]">
            {t("review.validatedPart", { value: qty(delivery.validatedQuantity ?? 0, unit) })}
          </span>
        )}
        {delivery.merit !== undefined && (
          <span className="font-mono text-[#F5C46B]">{t("review.merit", { merit: format.number(delivery.merit) })}</span>
        )}
        {delivery.reward !== undefined && (
          <span className="font-mono text-nexus-ink">
            {format.number(delivery.reward)} aUEC
            {delivery.paidAt ? ` · ${t("review.paid")}` : ` · ${t("review.unpaid")}`}
          </span>
        )}
      </p>
      {delivery.lotName && <p className={MUTED}>{t("review.lot", { name: delivery.lotName })}</p>}
      {delivery.note && <p className="text-nexus-bright">« {delivery.note} »</p>}
      {proof?.gameLog && (
        <p className="text-[#7FF0D0]">
          {t("review.proofGameLog", {
            title: proof.gameLog.missionTitle,
            when: format.dateTime(new Date(proof.gameLog.at), { dateStyle: "short", timeStyle: "short" }),
          })}
        </p>
      )}
      {proof?.patrol && (
        <p className={proof.patrol.nearFixes ? "text-[#7FF0D0]" : MUTED}>
          {proof.patrol.nearKm !== undefined
            ? t("review.proofPatrol", {
                fixes: proof.patrol.fixes,
                near: proof.patrol.nearFixes ?? 0,
                km: format.number(proof.patrol.nearKm),
              })
            : t("review.proofPatrolNoPlace", { fixes: proof.patrol.fixes })}
        </p>
      )}
      {delivery.nearDelivery && (
        <p className="text-amber-200">{t("review.near", { name: delivery.nearDelivery.userName })}</p>
      )}
      {delivery.reason && (
        <p className={cn(delivery.status === "REFUSED" ? "text-red-200" : MUTED)}>
          {t("review.reasonShown", { reason: delivery.reason })}
        </p>
      )}
    </div>
  );
}
