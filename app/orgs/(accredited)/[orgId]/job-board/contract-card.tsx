import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import type { ContractReward, OrgContract } from "@/types/job-board";
import { EngageButton } from "./actions";
import {
  ContractProgress,
  Fact,
  KindIcon,
  MUTED,
  Pill,
  PriorityPill,
  qty,
} from "./ui";

type T = Awaited<ReturnType<typeof getTranslations<"JobBoard">>>;
type F = Awaited<ReturnType<typeof getFormatter>>;

/** La paie en une ligne : par unité, enveloppe, texte, ou rien. */
export function rewardLabel(reward: ContractReward, unit: string | undefined, t: T, format: F): string {
  if (reward.kind === "perUnit") {
    return t("reward.perUnit", { amount: format.number(reward.amount), unit: unit ?? t("unitShort") });
  }
  if (reward.kind === "pool") return t("reward.pool", { amount: format.number(reward.amount) });
  if (reward.kind === "text") return reward.text;
  return t("reward.none");
}

/** Ce qu'il faut pour remplir le contrat : « 10 SCU · Q ≥ 800 », la mission, le lieu. */
export function objectLabel(contract: OrgContract, t: T): string {
  if (contract.kind === "collect") {
    return `${qty(contract.target, contract.unit)} × ${contract.name ?? ""}`;
  }
  if (contract.kind === "mission") {
    return t("object.mission", { count: contract.target, title: contract.mission?.title ?? "" });
  }
  if (contract.kind === "patrol") {
    return t("object.patrol", { count: contract.target, place: contract.place?.name ?? "—" });
  }
  return t("object.task", { count: contract.target });
}

/** Une carte du tableau : quoi, combien, l'avancement, la paie, et « M'engager ». */
export async function ContractCard({ contract }: { contract: OrgContract }) {
  const t = await getTranslations("JobBoard");
  const format = await getFormatter();
  const href = `/orgs/${contract.orgId}/job-board/${contract.id}`;
  const now = new Date();
  const due = contract.dueAt ? new Date(contract.dueAt) : null;
  const soon = due ? due.getTime() - now.getTime() < 2 * 24 * 60 * 60 * 1000 : false;

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-xl border bg-nexus-shade-39 p-3.5",
        contract.supply
          ? "border-[#7FF0D0] shadow-[inset_0_0_0_1px_rgba(127,240,208,0.25)]"
          : contract.myPart?.engaged
            ? "border-[#F5C46B]/60"
            : "border-nexus-accent/15",
      )}
    >
      <div className="flex items-start gap-2">
        <KindIcon kind={contract.kind} className="mt-0.5 shrink-0" />
        <div className="min-w-0">
          <h3 className="text-base leading-tight font-semibold text-nexus-ink">
            <Link href={href} className="hover:underline focus:outline-hidden focus-visible:underline">
              {contract.title}
            </Link>
          </h3>
          <span className="text-[11.5px] text-nexus-dim">
            {t(`kinds.${contract.kind}`)} · {t(`modes.${contract.mode}`)}
            {contract.recurrence && ` · ${t("recurring", { days: contract.recurrence.periodDays })}`}
          </span>
        </div>
        <span className="ml-auto flex shrink-0 flex-wrap justify-end gap-1">
          {contract.priority && <PriorityPill>{t("priority")}</PriorityPill>}
          {contract.status !== "OPEN" && (
            <Pill kind="contract" status={contract.status}>
              {t(`status.${contract.status}`)}
            </Pill>
          )}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Fact label={t("fields.object")}>{objectLabel(contract, t)}</Fact>
        {contract.kind === "collect" ? (
          <Fact label={t("fields.quality")} accent={contract.minQuality !== undefined}>
            {contract.minQuality !== undefined ? `≥ ${contract.minQuality}` : "—"}
          </Fact>
        ) : (
          <Fact label={t("fields.merit")}>
            {t("meritPer", { merit: format.number(contract.meritPerUnit) })}
          </Fact>
        )}
        <Fact label={t("fields.reward")} accent={contract.reward.kind !== "none"}>
          {rewardLabel(contract.reward, contract.unit, t, format)}
        </Fact>
      </div>

      <div className="space-y-1">
        <ContractProgress contract={contract} label={t("progress.label")} />
        <p className="flex flex-wrap gap-x-3 font-mono text-[11.5px] text-nexus-soft">
          <span className="text-[#F5C46B]">
            {t("progress.validated", { value: qty(contract.validated), target: qty(contract.target, contract.unit) })}
          </span>
          {contract.pending > 0 && <span>{t("progress.pending", { value: qty(contract.pending) })}</span>}
          {contract.promised > 0 && <span>{t("progress.promised", { value: qty(contract.promised) })}</span>}
        </p>
      </div>

      {contract.supply && (
        <p className="text-xs text-[#7FF0D0]">
          {contract.supply.locationName
            ? t("youHaveAt", {
                quantity: qty(contract.supply.quantity, contract.unit),
                location: contract.supply.locationName,
              })
            : t("youHave", { quantity: qty(contract.supply.quantity, contract.unit) })}
        </p>
      )}
      {contract.myPart && (
        <p className="text-xs text-[#F5C46B]">
          {t("myPart", {
            validated: qty(contract.myPart.validated),
            pending: qty(contract.myPart.pending),
            promised: qty(contract.myPart.promised),
          })}
        </p>
      )}

      <div className="mt-auto flex items-center gap-2 pt-1">
        <span className={cn("min-w-0 truncate text-xs", MUTED)}>
          {t("participants", { count: contract.participants })}
          {due && (
            <span className={soon ? "text-[#F5C46B]" : undefined}>
              {" · "}
              {contract.recurrence
                ? t("renews", { when: format.relativeTime(due, now) })
                : t("due", { when: format.relativeTime(due, now) })}
            </span>
          )}
        </span>
        <span className="ml-auto">
          <EngageButton contract={contract} />
        </span>
      </div>
    </article>
  );
}
