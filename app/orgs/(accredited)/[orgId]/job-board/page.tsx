import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ObjectId } from "bson";
import { getFormatter, getTranslations } from "next-intl/server";
import { MagnifyingGlassIcon } from "@heroicons/react/20/solid";
import { auth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import {
  listJobBoard,
  listReviewQueue,
  meritRanking,
  type Actor,
} from "@/lib/job-board";
import { CONTRACT_KINDS, isContractKind, monthKey, type JobBoardTab } from "@/types/job-board";
import { DeliveryActions } from "./actions";
import { ContractCard } from "./contract-card";
import { DeliveryLine } from "./delivery-line";
import { Chip, FIELD, JOB_BUTTON, MUTED, PAGE_PANEL, qty } from "./ui";

export const metadata: Metadata = {
  title: "Job Board de l'organisation",
  description: "Les contrats de votre organisation Star Citizen : collectes, missions, patrouilles et tâches.",
  robots: { index: false, follow: false },
};

type Search = { tab?: string; kind?: string; q?: string; month?: string };

const TABS = ["board", "mine", "review", "merit", "done"] as const;
type Tab = (typeof TABS)[number];

function withParams(orgId: string, search: Search, changes: Partial<Search>) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries({ ...search, ...changes })) {
    if (value) params.set(name, value);
  }
  const query = params.toString();
  return `/orgs/${orgId}/job-board${query ? `?${query}` : ""}`;
}

/** Le mois d'avant ou d'après, « 2026-12 » → « 2026-11 ». */
function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split("-").map(Number);
  return monthKey(new Date(Date.UTC(year, index - 1 + by, 1)));
}

export default async function JobBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Search>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");
  const actor: Actor = {
    id: new ObjectId(session.user.id),
    name: session.user.name || session.user.email || "?",
  };
  const { orgId } = await params;
  const search = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(search.tab ?? "") ? (search.tab as Tab) : "board";
  const kind = isContractKind(search.kind) ? search.kind : undefined;
  const t = await getTranslations("JobBoard");
  const format = await getFormatter();

  const listTab: JobBoardTab = tab === "merit" ? "board" : tab;
  const board = await listJobBoard(actor, orgId, { tab: listTab, kind, q: search.q }).catch(
    () => null,
  );
  if (!board) {
    return (
      <div className={PAGE_PANEL}>
        <h1 className="text-2xl font-bold text-nexus-ink">{t("title")}</h1>
        <p className={cn("text-sm", MUTED)}>{t("membersOnly")}</p>
      </div>
    );
  }
  const [review, merit] = await Promise.all([
    tab === "review" ? listReviewQueue(actor, orgId) : Promise.resolve([]),
    tab === "merit"
      ? // Un mois mal formé dans l'adresse retombe sur le mois courant.
        meritRanking(actor, orgId, search.month).catch(() => meritRanking(actor, orgId))
      : Promise.resolve(null),
  ]);

  const base = `/orgs/${orgId}/job-board`;
  const tabs = TABS.map((id) => ({
    id,
    href: id === "board" ? base : `${base}?tab=${id}`,
    label: t(`tabs.${id}`),
    count: id === "review" ? board.toReview : 0,
  }));

  return (
    <div className={PAGE_PANEL}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0">
          <Link href={`/orgs/${orgId}`} className={cn("text-xs hover:underline", MUTED)}>
            {board.org.name}
          </Link>
          <h1 className="text-2xl font-bold text-nexus-ink">{t("title")}</h1>
        </div>
        {board.isEditor && (
          <Link href={`${base}/new`} className={cn(JOB_BUTTON, "ml-auto")}>
            {t("publish")}
          </Link>
        )}
        <p className={cn("basis-full text-sm", MUTED)}>{t("subtitle")}</p>
      </div>

      <nav className="flex flex-wrap gap-1 border-b border-nexus-accent/15" aria-label={t("tabs.label")}>
        {tabs.map((entry) => (
          <Link
            key={entry.id}
            href={entry.href}
            aria-current={tab === entry.id ? "page" : undefined}
            className={cn(
              "px-3 py-2 text-sm",
              tab === entry.id
                ? "text-nexus-ink shadow-[inset_0_-2px_0_#F5C46B]"
                : "text-nexus-soft hover:text-nexus-ink",
            )}
          >
            {entry.label}
            {entry.count > 0 && (
              <span className="ml-1 font-mono text-[11px] text-[#F5C46B]">{entry.count}</span>
            )}
          </Link>
        ))}
      </nav>

      {(tab === "board" || tab === "mine" || tab === "done") && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={withParams(orgId, search, { kind: undefined })}>
              <Chip on={!kind}>{t("kindAll")}</Chip>
            </Link>
            {CONTRACT_KINDS.map((value) => (
              <Link key={value} href={withParams(orgId, search, { kind: value })}>
                <Chip on={kind === value}>{t(`kinds.${value}`)}</Chip>
              </Link>
            ))}
            <form action={base} className="relative ml-auto w-full sm:w-64">
              {search.tab && <input type="hidden" name="tab" value={search.tab} />}
              {kind && <input type="hidden" name="kind" value={kind} />}
              <MagnifyingGlassIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-nexus-dim"
              />
              <input
                name="q"
                defaultValue={search.q}
                placeholder={t("searchPlaceholder")}
                aria-label={t("searchPlaceholder")}
                className={cn(FIELD, "pl-8")}
              />
            </form>
          </div>
          {board.contracts.length === 0 ? (
            <p className={cn("text-sm", MUTED)}>{t(`empty.${tab}`)}</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3">
              {board.contracts.map((contract) => (
                <ContractCard key={contract.id} contract={contract} />
              ))}
            </div>
          )}
        </>
      )}

      {tab === "review" &&
        (review.length === 0 ? (
          <p className={cn("text-sm", MUTED)}>{t("empty.review")}</p>
        ) : (
          <ul className="space-y-2">
            {review.map(({ delivery, contract }) => (
              <li
                key={delivery.id}
                className="flex flex-wrap items-start gap-3 rounded-xl border border-nexus-accent/15 bg-nexus-shade-39 p-3.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <Link
                    href={`${base}/${contract.id}#livraison-${delivery.id}`}
                    className="text-sm font-semibold text-nexus-ink hover:underline"
                  >
                    {contract.title}
                  </Link>
                  <p className={cn("text-xs", MUTED)}>
                    {t("progress.validated", {
                      value: qty(contract.validated),
                      target: qty(contract.target, contract.unit),
                    })}
                  </p>
                  <DeliveryLine delivery={delivery} unit={contract.unit} kind={contract.kind} />
                </div>
                <DeliveryActions
                  delivery={delivery}
                  contract={{ canReview: true, kind: contract.kind, unit: contract.unit }}
                  viewerId={String(actor.id)}
                />
              </li>
            ))}
          </ul>
        ))}

      {tab === "merit" && merit && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Link
              href={withParams(orgId, { tab: "merit" }, { month: shiftMonth(merit.month, -1) })}
              className="rounded px-2 py-1 text-sm text-nexus-soft hover:text-nexus-ink"
              aria-label={t("merit.previous")}
            >
              ‹
            </Link>
            <h2 className="text-lg font-semibold text-nexus-ink">
              {t("merit.title", {
                month: format.dateTime(new Date(`${merit.month}-01T12:00:00Z`), {
                  month: "long",
                  year: "numeric",
                }),
              })}
            </h2>
            {merit.month < monthKey(new Date()) && (
              <Link
                href={withParams(orgId, { tab: "merit" }, { month: shiftMonth(merit.month, 1) })}
                className="rounded px-2 py-1 text-sm text-nexus-soft hover:text-nexus-ink"
                aria-label={t("merit.next")}
              >
                ›
              </Link>
            )}
          </div>
          {merit.rows.length === 0 ? (
            <p className={cn("text-sm", MUTED)}>{t("merit.empty")}</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-nexus-accent/15">
              <table className="w-full text-sm">
                <thead className="bg-nexus-shade-29 text-left text-[10.5px] tracking-wider text-nexus-dim uppercase">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">{t("merit.member")}</th>
                    <th className="px-3 py-2 text-right">{t("merit.points")}</th>
                    <th className="px-3 py-2 text-right">{t("merit.deliveries")}</th>
                    <th className="px-3 py-2 text-right">{t("merit.reward")}</th>
                    <th className="px-3 py-2 text-right">{t("merit.unpaid")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nexus-accent/10">
                  {merit.rows.map((row, index) => (
                    <tr key={row.user.id} className={row.user.id === String(actor.id) ? "bg-[#F5C46B]/8" : undefined}>
                      <td className="px-3 py-2 font-mono text-[#F5C46B]">{index + 1}</td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-2 text-nexus-ink">
                          <Image
                            src={row.user.avatar || "/avatar_empty.png"}
                            alt=""
                            width={24}
                            height={24}
                            className="size-6 rounded-full object-cover"
                          />
                          {row.user.name}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[#F5C46B]">{format.number(row.merit)}</td>
                      <td className="px-3 py-2 text-right font-mono">{row.deliveries}</td>
                      <td className="px-3 py-2 text-right font-mono">{format.number(row.reward)}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {row.unpaid > 0 ? format.number(row.unpaid) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
