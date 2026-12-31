import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import db from "@/lib/db";
import { ObjectId } from "bson";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Organization } from "@/app/orgs/page";
import { OrgInventoryGrid } from "./components";

export const metadata: Metadata = {
  title: "Inventaire de l'organisation",
  description:
    "Consultez l'inventaire partagé de votre organisation Star Citizen sur Nexus Tools.",
  robots: { index: false, follow: false },
};

export default async function OrgInventoryPage({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) redirect("/login");

  const t = await getTranslations("Inventory");

  const tNav = await getTranslations("Organizations");

  // Fetch org metadata for the breadcrumb + access check
  const org = await db
    .db()
    .collection<Organization>("organizations")
    .findOne(
      { _id: orgId },
      { projection: { name: 1, public: 1, members: 1 } }
    );

  if (!org) notFound();

  const isMember = org.members.some((m) =>
    new ObjectId(m.userId).equals(session.user.id)
  );
  if (!isMember && !org.public) {
    redirect(`/orgs/${orgId}`);
  }

  return (
    <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">{tNav("home")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink href="/orgs">Organizations</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink href={`/orgs/${orgId}`}>{org.name}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{t("orgInventoryTitle")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div>
        <h1 className="text-2xl font-bold mb-1">{t("orgInventoryTitle")}</h1>
        <p>{t("orgInventoryHeader")}</p>
      </div>

      <OrgInventoryGrid orgId={orgId} />
    </div>
  );
}
