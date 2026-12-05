import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ObjectId } from "bson";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { getContractDetail, listJobBoard } from "@/lib/job-board";
import { ContractForm } from "../../contract-form";
import { MUTED, PAGE_PANEL } from "../../ui";

export const metadata: Metadata = {
  title: "Modifier un contrat",
  robots: { index: false, follow: false },
};

export default async function EditContractPage({
  params,
}: {
  params: Promise<{ orgId: string; id: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) redirect("/login");
  const { orgId, id } = await params;
  const t = await getTranslations("JobBoard");
  const actor = { id: new ObjectId(session.user.id), name: session.user.name || "?" };
  const [detail, board] = await Promise.all([
    getContractDetail(actor, id).catch(() => null),
    listJobBoard(actor, orgId, { tab: "mine" }).catch(() => null),
  ]);
  if (!detail || detail.contract.orgId !== orgId) notFound();
  if (!board?.isEditor) {
    return (
      <div className={PAGE_PANEL}>
        <p className={cn("text-sm", MUTED)}>{t("editorsOnly")}</p>
      </div>
    );
  }
  return (
    <div className={cn(PAGE_PANEL, "max-w-4xl")}>
      <Link href={`/orgs/${orgId}/job-board/${id}`} className={cn("text-sm hover:underline", MUTED)}>
        ← {detail.contract.title}
      </Link>
      <h1 className="text-2xl font-bold text-[#E3F1FF]">{t("form.editTitle")}</h1>
      <ContractForm orgId={orgId} members={board.members} me={session.user.id} contract={detail.contract} />
    </div>
  );
}
