"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { BriefcaseIcon } from "@heroicons/react/24/outline";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { ContractNotice } from "@/types/job-board";

type NoticesResponse = {
  notices: ContractNotice[];
  unseen: number;
  alertsOff: boolean;
};

/**
 * La cloche du Job Board : un nouveau contrat de l'orga, une livraison à
 * valider, une livraison validée ou refusée, une promesse libérée, un
 * contrat rempli, une paie. L'ouvrir marque tout comme vu ; la case du bas
 * coupe l'annonce des nouveaux contrats.
 */
export function JobBoardBell({
  initialUnseen,
  className,
}: {
  initialUnseen: number;
  className: string;
}) {
  const t = useTranslations("JobBoard.bell");
  const format = useFormatter();
  const [unseen, setUnseen] = useState(initialUnseen);
  const [data, setData] = useState<NoticesResponse | null>(null);
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    const response = await fetch("/api/me/job-notices").catch(() => null);
    if (!response?.ok) {
      setFailed(true);
      return;
    }
    const body = (await response.json()) as NoticesResponse;
    setData(body);
    if (body.unseen > 0) {
      void fetch("/api/me/job-notices", { method: "POST" });
    }
    setUnseen(0);
  }

  async function toggleAlerts(off: boolean) {
    setData((current) => (current ? { ...current, alertsOff: off } : current));
    const response = await fetch("/api/me/job-notices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ alertsOff: off }),
    }).catch(() => null);
    if (!response?.ok) {
      setData((current) => (current ? { ...current, alertsOff: !off } : current));
    }
  }

  function line(notice: ContractNotice) {
    return t.rich(notice.type, {
      name: notice.actorName,
      summary: notice.summary,
      org: notice.orgName ?? "",
      quantity: notice.quantity !== undefined ? format.number(notice.quantity) : "",
      merit: notice.merit !== undefined ? format.number(notice.merit) : "0",
      b: (chunks: React.ReactNode) => <b className="font-semibold">{chunks}</b>,
    });
  }

  return (
    <Popover onOpenChange={(open) => open && void load()}>
      <PopoverTrigger asChild>
        <button type="button" className={className}>
          <span className="sr-only">
            {unseen > 0 ? t("labelUnseen", { count: unseen }) : t("label")}
          </span>
          <BriefcaseIcon aria-hidden="true" className="size-5.5" />
          {unseen > 0 && (
            <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#F5C46B] px-1 text-xs font-bold text-nexus-abyss">
              {unseen > 9 ? "9+" : unseen}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] p-0">
        <div className="flex items-center justify-between border-b border-nexus-accent/15 px-4 py-2.5">
          <span className="text-sm font-semibold">{t("title")}</span>
          <Link href="/orgs" className="text-xs text-nexus-bright hover:underline">
            {t("openOrgs")}
          </Link>
        </div>
        {failed ? (
          <p className="px-4 py-3 text-sm text-red-300">{t("error")}</p>
        ) : data === null ? (
          <p className="px-4 py-3 text-sm text-white/60">{t("loading")}</p>
        ) : data.notices.length === 0 ? (
          <p className="px-4 py-3 text-sm text-white/60">{t("empty")}</p>
        ) : (
          <ul className="max-h-[60vh] divide-y divide-nexus-accent/10 overflow-y-auto">
            {data.notices.map((notice) => (
              <li key={notice.id}>
                <Link
                  href={notice.path}
                  className={cn(
                    "block space-y-1 px-4 py-3 text-sm hover:bg-nexus-accent/8",
                    !notice.seen && "bg-[#F5C46B]/8",
                  )}
                >
                  <p>{line(notice)}</p>
                  {notice.reason && (
                    <p className="line-clamp-2 text-xs text-white/60">« {notice.reason} »</p>
                  )}
                  <p className="text-xs text-white/45">
                    {format.relativeTime(new Date(notice.at), new Date())}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {data && (
          <label className="flex cursor-pointer items-start gap-2 border-t border-nexus-accent/15 px-4 py-2.5 text-xs text-nexus-soft">
            <input
              type="checkbox"
              checked={!data.alertsOff}
              onChange={(event) => void toggleAlerts(!event.target.checked)}
              className="mt-0.5 size-3.5 accent-[#F5C46B]"
            />
            {t("alerts")}
          </label>
        )}
      </PopoverContent>
    </Popover>
  );
}
