import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ObjectId } from "bson";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { listJobBoard } from "@/lib/job-board";
import { ContractForm } from "../contract-form";
import { MUTED, PAGE_PANEL } from "../ui";

export const metadata: Metadata = {
  title: "Publier un contrat",
  robots: { index: false, follow: false },
};

export default async function NewContractPage({ params }: { params: Promise<{ orgId: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");
  const { orgId } = await params;
  const t = await getTranslations("JobBoard");
  const board = await listJobBoard(
    { id: new ObjectId(session.user.id), name: session.user.name || "?" },
    orgId,
    { tab: "mine" },
  ).catch(() => null);
  if (!board?.isEditor) {
    return (
      <div className={PAGE_PANEL}>
        <p className={cn("text-sm", MUTED)}>{board ? t("editorsOnly") : t("membersOnly")}</p>
      </div>
    );
  }
  return (
    <div className={cn(PAGE_PANEL, "max-w-4xl")}>
      <Link href={`/orgs/${orgId}/job-board`} className={cn("text-sm hover:underline", MUTED)}>
        ← {t("back", { org: board.org.name })}
      </Link>
      <h1 className="text-2xl font-bold text-[#E3F1FF]">{t("form.newTitle")}</h1>
      <ContractForm orgId={orgId} members={board.members} me={session.user.id} />
    </div>
  );
}
