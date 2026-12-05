"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import {
  DELIVERY_HOWS,
  type ContractDelivery,
  type ContractDetail,
  type DeliveryHow,
  type OrgContract,
} from "@/types/job-board";
import {
  DANGER_BUTTON_SM,
  FIELD,
  GHOST_BUTTON,
  GHOST_BUTTON_SM,
  JOB_BUTTON,
  JOB_BUTTON_SM,
  LABEL,
  MUTED,
} from "./ui";

/**
 * Les gestes du Job Board côté navigateur : s'engager, prendre un créneau,
 * déclarer une livraison, valider ou refuser, marquer payé, gérer le contrat.
 * Chaque geste appelle l'API puis relit la page.
 */

function useJobApi() {
  const t = useTranslations("JobBoard");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(
    url: string,
    method: "POST" | "PATCH" | "DELETE",
    body?: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = (data as { error?: string }).error;
        setError(t.has(`errors.${code}`) ? t(`errors.${code}`) : t("errors.generic"));
        return null;
      }
      router.refresh();
      return data as Record<string, unknown>;
    } catch {
      setError(t("errors.generic"));
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { call, busy, error, t };
}

function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-xs text-red-300">
      {error}
    </p>
  );
}

const contractUrl = (id: string) => `/api/job-board/${encodeURIComponent(id)}`;

/** « M'engager » d'une carte du tableau : sans promesse chiffrée, on la précise sur la fiche. */
export function EngageButton({ contract }: { contract: OrgContract }) {
  const { call, busy, error, t } = useJobApi();
  if (contract.myPart?.engaged) {
    return <span className="text-xs font-semibold text-[#F5C46B]">{t("engaged")}</span>;
  }
  if (contract.status !== "OPEN" || contract.kind === "patrol") return null;
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={JOB_BUTTON_SM}
        disabled={busy}
        onClick={() => void call(`${contractUrl(contract.id)}/parts`, "POST", {})}
      >
        {t("engage")}
      </button>
      <ErrorLine error={error} />
    </span>
  );
}

/** Le panneau d'engagement de la fiche : ce que je compte livrer, ou me désengager. */
export function EngagePanel({ contract }: { contract: OrgContract }) {
  const { call, busy, error, t } = useJobApi();
  const mine = contract.myPart;
  const engaged = mine?.engaged === true;
  const [promised, setPromised] = useState(
    mine?.promised ? String(mine.promised) : contract.mode === "solo" ? String(contract.target) : "",
  );
  const open = contract.status === "OPEN" || (contract.status === "TAKEN" && !!mine);
  if (!open && !mine) return null;
  return (
    <div className="space-y-2">
      {contract.kind !== "patrol" && open && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void call(`${contractUrl(contract.id)}/parts`, "POST", {
              promised: promised === "" ? null : Number(promised.replace(",", ".")),
            });
          }}
        >
          <label className="min-w-0 flex-1">
            <span className={LABEL}>
              {t("promise", { unit: contract.unit ?? t("units") })}
            </span>
            <input
              className={FIELD}
              inputMode="decimal"
              value={promised}
              onChange={(event) => setPromised(event.target.value)}
              placeholder={t("promisePlaceholder")}
            />
          </label>
          <button type="submit" className={JOB_BUTTON} disabled={busy}>
            {engaged ? t("update") : t("engage")}
          </button>
        </form>
      )}
      <p className={cn("text-xs", MUTED)}>{t("promiseHint")}</p>
      {engaged && (
        <button
          type="button"
          className={GHOST_BUTTON_SM}
          disabled={busy}
          onClick={() => void call(`${contractUrl(contract.id)}/parts`, "DELETE")}
        >
          {t("leave")}
        </button>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

/** Un créneau de patrouille : le prendre, ou le rendre. */
export function SlotButton({
  contract,
  slotId,
  mine,
  free,
}: {
  contract: OrgContract;
  slotId: string;
  mine: boolean;
  free: boolean;
}) {
  const { call, busy, error, t } = useJobApi();
  if (mine) {
    return (
      <span className="flex flex-col items-end gap-1">
        <button
          type="button"
          className={GHOST_BUTTON_SM}
          disabled={busy}
          onClick={() =>
            void call(`${contractUrl(contract.id)}/parts?slot=${encodeURIComponent(slotId)}`, "DELETE")
          }
        >
          {t("slots.release")}
        </button>
        <ErrorLine error={error} />
      </span>
    );
  }
  if (!free || contract.status !== "OPEN") return null;
  return (
    <span className="flex flex-col items-end gap-1">
      <button
        type="button"
        className={JOB_BUTTON_SM}
        disabled={busy}
        onClick={() => void call(`${contractUrl(contract.id)}/parts`, "POST", { slotIds: [slotId] })}
      >
        {t("slots.take")}
      </button>
      <ErrorLine error={error} />
    </span>
  );
}

/** Déclarer une livraison : elle attend le réceptionnaire, qui seul la fait compter. */
export function DeclareForm({ detail }: { detail: ContractDetail }) {
  const { call, busy, error, t } = useJobApi();
  const contract = detail.contract;
  const [quantity, setQuantity] = useState(contract.kind === "collect" ? "" : "1");
  const [quality, setQuality] = useState("");
  const [how, setHow] = useState<DeliveryHow>("deposit");
  const [note, setNote] = useState("");
  const [lotId, setLotId] = useState("");
  const mySlots = (contract.slots ?? []).filter((slot) =>
    contract.myPart?.slotIds.includes(slot.id),
  );
  const declaredSlots = new Set(
    detail.deliveries
      .filter(
        (one) =>
          one.slotId &&
          one.cycle === contract.cycle &&
          (one.status === "PENDING" || one.status === "VALIDATED"),
      )
      .map((one) => one.slotId!),
  );
  const openSlots = mySlots.filter((slot) => !declaredSlots.has(slot.id));
  const [chosenSlot, setSlotId] = useState(openSlots[0]?.id ?? "");
  // Après une déclaration, le créneau choisi quitte la liste : le suivant le remplace.
  const slotId = openSlots.some((slot) => slot.id === chosenSlot)
    ? chosenSlot
    : (openSlots[0]?.id ?? "");
  const [sent, setSent] = useState(false);

  if (contract.status !== "OPEN" && contract.status !== "TAKEN") return null;
  if (contract.status === "TAKEN" && !contract.myPart) return null;
  const needsSlot = contract.kind === "patrol" && (contract.slots?.length ?? 0) > 0;
  if (needsSlot && openSlots.length === 0) {
    return <p className={cn("text-xs", MUTED)}>{t("declare.takeSlotFirst")}</p>;
  }

  function pickLot(id: string) {
    setLotId(id);
    const lot = detail.lots.find((one) => one.id === id);
    if (lot) {
      if (!quantity) setQuantity(String(Math.min(lot.quantity, contract.remaining || lot.quantity)));
      if (lot.quality !== undefined) setQuality(String(lot.quality));
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setSent(false);
        const done = await call(`${contractUrl(contract.id)}/deliveries`, "POST", {
          quantity: Number(quantity.replace(",", ".")),
          ...(quality !== "" && { quality: Number(quality) }),
          how,
          ...(note.trim() && { note }),
          ...(lotId && { inventoryItemId: lotId }),
          ...(needsSlot && { slotId }),
        });
        if (done) {
          setSent(true);
          setNote("");
          setLotId("");
          if (contract.kind === "collect") setQuantity("");
        }
      }}
    >
      {contract.kind === "collect" && detail.lots.length > 0 && (
        <label className="block">
          <span className={LABEL}>{t("declare.lot")}</span>
          <select className={FIELD} value={lotId} onChange={(event) => pickLot(event.target.value)}>
            <option value="">{t("declare.noLot")}</option>
            {detail.lots.map((lot) => (
              <option key={lot.id} value={lot.id}>
                {lot.name} · {lot.quantity} {contract.unit ?? ""}
                {lot.quality !== undefined ? ` · Q ${lot.quality}` : ""}
                {lot.locationName ? ` · ${lot.locationName}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {needsSlot && (
        <label className="block">
          <span className={LABEL}>{t("declare.slot")}</span>
          <select className={FIELD} value={slotId} onChange={(event) => setSlotId(event.target.value)}>
            {openSlots.map((slot) => (
              <option key={slot.id} value={slot.id}>
                {new Date(slot.start).toLocaleString()} → {new Date(slot.end).toLocaleTimeString()}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-2">
        {!needsSlot && (
          <label className="block">
            <span className={LABEL}>
              {contract.kind === "collect"
                ? t("declare.quantity", { unit: contract.unit ?? t("units") })
                : t(`declare.count.${contract.kind}`)}
            </span>
            <input
              className={FIELD}
              inputMode="decimal"
              required
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </label>
        )}
        {contract.kind === "collect" && (
          <label className="block">
            <span className={LABEL}>{t("declare.quality")}</span>
            <input
              className={FIELD}
              inputMode="numeric"
              value={quality}
              placeholder={contract.minQuality !== undefined ? `≥ ${contract.minQuality}` : "—"}
              onChange={(event) => setQuality(event.target.value)}
            />
          </label>
        )}
        {contract.kind === "collect" && (
          <label className="col-span-2 block">
            <span className={LABEL}>{t("declare.how")}</span>
            <select
              className={FIELD}
              value={how}
              onChange={(event) => setHow(event.target.value as DeliveryHow)}
            >
              {DELIVERY_HOWS.map((value) => (
                <option key={value} value={value}>
                  {t(`how.${value}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <label className="block">
        <span className={LABEL}>{t("declare.note")}</span>
        <input
          className={FIELD}
          value={note}
          maxLength={500}
          placeholder={t(`declare.notePlaceholder.${contract.kind}`)}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {contract.kind === "mission" && <p className={cn("text-xs", MUTED)}>{t("declare.missionHint")}</p>}
      {contract.kind === "patrol" && <p className={cn("text-xs", MUTED)}>{t("declare.patrolHint")}</p>}
      <button type="submit" className={JOB_BUTTON} disabled={busy}>
        {t("declare.submit")}
      </button>
      {sent && <p className="text-xs text-emerald-200">{t("declare.sent")}</p>}
      <ErrorLine error={error} />
    </form>
  );
}

/** Ce que le validateur fait d'une livraison, ou le livreur tant qu'elle attend. */
export function DeliveryActions({
  delivery,
  contract,
  viewerId,
}: {
  delivery: ContractDelivery;
  contract: Pick<OrgContract, "canReview" | "kind" | "unit"> & { canManage?: boolean };
  viewerId: string;
}) {
  const { call, busy, error, t } = useJobApi();
  const [mode, setMode] = useState<"idle" | "partial" | "refuse">("idle");
  const [quantity, setQuantity] = useState(String(delivery.quantity));
  const [reason, setReason] = useState("");
  const url = `/api/job-board/deliveries/${encodeURIComponent(delivery.id)}`;
  const mine = delivery.user.id === viewerId;
  // Un réceptionnaire ne tranche pas ses propres livraisons : un éditeur s'en charge.
  const reviews = contract.canReview && !(mine && !contract.canManage);

  if (delivery.status === "PENDING") {
    if (!reviews) {
      return mine ? (
        <span className="flex flex-col items-end gap-1">
          <button
            type="button"
            className={GHOST_BUTTON_SM}
            disabled={busy}
            onClick={() => void call(url, "PATCH", { action: "withdraw" })}
          >
            {t("review.withdraw")}
          </button>
          <ErrorLine error={error} />
        </span>
      ) : null;
    }
    return (
      <div className="flex flex-col items-end gap-2">
        {mode === "idle" && (
          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              className={JOB_BUTTON_SM}
              disabled={busy}
              onClick={() => void call(url, "PATCH", { action: "validate" })}
            >
              {t("review.validate")}
            </button>
            {(contract.kind === "collect" || delivery.quantity > 1) && (
              <button type="button" className={GHOST_BUTTON_SM} onClick={() => setMode("partial")}>
                {t("review.partial")}
              </button>
            )}
            <button type="button" className={DANGER_BUTTON_SM} onClick={() => setMode("refuse")}>
              {t("review.refuse")}
            </button>
          </div>
        )}
        {mode === "partial" && (
          <form
            className="flex flex-wrap items-center justify-end gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void call(url, "PATCH", {
                action: "validate",
                quantity: Number(quantity.replace(",", ".")),
                ...(reason.trim() && { reason }),
              });
            }}
          >
            <input
              className={cn(FIELD, "h-7 w-20 text-xs")}
              inputMode="decimal"
              aria-label={t("review.quantity")}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
            <input
              className={cn(FIELD, "h-7 w-44 text-xs")}
              placeholder={t("review.partialReason")}
              value={reason}
              maxLength={300}
              onChange={(event) => setReason(event.target.value)}
            />
            <button type="submit" className={JOB_BUTTON_SM} disabled={busy}>
              {t("review.validate")}
            </button>
            <button type="button" className={GHOST_BUTTON_SM} onClick={() => setMode("idle")}>
              {t("cancel")}
            </button>
          </form>
        )}
        {mode === "refuse" && (
          <form
            className="flex flex-wrap items-center justify-end gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void call(url, "PATCH", { action: "refuse", reason });
            }}
          >
            <input
              className={cn(FIELD, "h-7 w-56 text-xs")}
              placeholder={t("review.reason")}
              required
              value={reason}
              maxLength={300}
              onChange={(event) => setReason(event.target.value)}
            />
            <button type="submit" className={DANGER_BUTTON_SM} disabled={busy}>
              {t("review.refuse")}
            </button>
            <button type="button" className={GHOST_BUTTON_SM} onClick={() => setMode("idle")}>
              {t("cancel")}
            </button>
          </form>
        )}
        <ErrorLine error={error} />
      </div>
    );
  }

  if (delivery.status === "VALIDATED" && delivery.reward && !delivery.paidAt && reviews) {
    return (
      <span className="flex flex-col items-end gap-1">
        <button
          type="button"
          className={GHOST_BUTTON_SM}
          disabled={busy}
          onClick={() => void call(url, "PATCH", { action: "pay" })}
        >
          {t("review.pay")}
        </button>
        <ErrorLine error={error} />
      </span>
    );
  }
  return null;
}

/** Ce que l'éditeur fait du contrat : modifier, clore, rouvrir. */
export function OwnerActions({ contract }: { contract: OrgContract }) {
  const { call, busy, error, t } = useJobApi();
  const [confirm, setConfirm] = useState(false);
  const closed = contract.status === "CLOSED";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {!closed && (
          <Link
            href={`/orgs/${contract.orgId}/job-board/${contract.id}/edit`}
            className={GHOST_BUTTON_SM}
          >
            {t("owner.edit")}
          </Link>
        )}
        {!closed &&
          (confirm ? (
            <>
              <button
                type="button"
                className={DANGER_BUTTON_SM}
                disabled={busy}
                onClick={() => void call(contractUrl(contract.id), "PATCH", { action: "close" })}
              >
                {t("owner.confirmClose")}
              </button>
              <button type="button" className={GHOST_BUTTON_SM} onClick={() => setConfirm(false)}>
                {t("cancel")}
              </button>
            </>
          ) : (
            <button type="button" className={GHOST_BUTTON_SM} onClick={() => setConfirm(true)}>
              {t("owner.close")}
            </button>
          ))}
        {closed && (
          <button
            type="button"
            className={GHOST_BUTTON_SM}
            disabled={busy}
            onClick={() => void call(contractUrl(contract.id), "PATCH", { action: "reopen" })}
          >
            {t("owner.reopen")}
          </button>
        )}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

export { GHOST_BUTTON };
