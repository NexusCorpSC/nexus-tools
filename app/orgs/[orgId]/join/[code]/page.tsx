import db from "@/lib/db";
import { JoinRequest, Organization } from "@/app/orgs/page";
import { ObjectId } from "bson";
import Image from "next/image";
import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { JoinRequestButton } from "@/app/orgs/[orgId]/join/[code]/components";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ orgId: string; code: string }>;
}): Promise<Metadata> {
  const { orgId, code } = await params;
  const org = await db
    .db()
    .collection<Organization>("organizations")
    .findOne({ _id: orgId, joinCode: code }, { projection: { name: 1, tag: 1, description: 1, image: 1 } });

  if (!org) return { title: "Invitation introuvable", robots: { index: false, follow: false } };

  return {
    title: `Rejoindre ${org.name} [${org.tag}]`,
    description: `Vous avez été invité à rejoindre l'organisation ${org.name} [${org.tag}] sur Nexus Tools.`,
    robots: { index: false, follow: false },
  };
}

export default async function JoinOrgPage({
  params,
}: {
  params: Promise<{ orgId: string; code: string }>;
}) {
  const { orgId, code } = await params;

  const organization = await db
    .db()
    .collection<Organization>("organizations")
    .findOne({ _id: orgId, joinCode: code });

  if (!organization) return notFound();
  const tNav = await getTranslations("Organizations");

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  let requestStatus: "NONE" | "PENDING" | "BLOCKED" | "MEMBER" = "NONE";

  if (session?.user) {
    const isMember = organization.members.some((m) =>
      m.userId.equals(new ObjectId(session.user!.id)),
    );
    if (isMember) {
      requestStatus = "MEMBER";
    } else {
      const existing = await db
        .db()
        .collection<JoinRequest>("joinRequests")
        .findOne({ orgId, userId: session.user.id });
      if (existing) {
        requestStatus = existing.status;
      }
    }
  }

  return (
    <div className="m-2 mx-auto max-w-xl space-y-6 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">{tNav("home")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink href="/orgs">{tNav("title")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink href={`/orgs/${orgId}`}>
              {organization.name}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Rejoindre</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-col items-center gap-4 text-center">
        <Image
          src={organization.image}
          alt={`Logo de ${organization.name}`}
          height={120}
          width={120}
          priority
          className="rounded-xl"
        />
        <h1 className="text-2xl font-bold">
          {organization.name}{" "}
          <span className="text-nexus-accent/75 font-normal">[{organization.tag}]</span>
        </h1>
        {organization.description && (
          <p className="text-nexus-accent/75 text-sm">{organization.description}</p>
        )}
      </div>

      <div className="flex justify-center">
        <JoinRequestButton
          orgId={orgId}
          code={code}
          isAuthenticated={!!session?.user}
          requestStatus={requestStatus}
        />
      </div>
    </div>
  );
}
