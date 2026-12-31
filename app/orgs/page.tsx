import db from "@/lib/db";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRightIcon } from "@heroicons/react/24/solid";
import Image from "next/image";
import { ObjectId } from "bson";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

export const metadata: Metadata = {
  title: "Organisations",
  description:
    "Rejoignez ou créez une organisation Star Citizen sur Nexus Tools. Gérez vos membres, partagez vos ressources et coordonnez vos activités.",
  openGraph: {
    title: "Organisations — Nexus Tools",
    description:
      "Découvrez les organisations publiques Star Citizen et rejoignez la communauté Nexus.",
    url: "https://tools.services.nexus/orgs",
  },
};

import type { DbOrganization } from "@/lib/orgs";

export type Organization = {
  _id: string;
  name: string;
  tag: string;
  description: string;
  image: string;
  members: { userId: ObjectId; rank: string; editor: boolean }[];
  public: boolean;
  joinCode?: string;
  reportHidden?: boolean;
  /** Créée par un joueur, depuis l'ouverture à tous ; absente avant. */
  createdBy?: ObjectId;
  validation?: DbOrganization["validation"];
};

export type JoinRequest = {
  _id: ObjectId;
  orgId: string;
  userId: string;
  status: "PENDING" | "BLOCKED";
  createdAt: Date;
};

export default async function OrganizationsPage() {
  const t = await getTranslations("Organizations");

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  const organizations = await db
    .db()
    .collection<Organization>("organizations")
    .find({ public: true, reportHidden: { $ne: true } })
    .project({ members: 0 })
    .limit(10)
    .toArray();
  const userOrganizations = session?.user
    ? await db
        .db()
        .collection<Organization>("organizations")
        .find({
          "members.userId": new ObjectId(session?.user?.id),
        })
        .project({
          _id: 1,
          name: 1,
          tag: 1,
          image: 1,
          members: { $elemMatch: { userId: new ObjectId(session?.user?.id) } },
        })
        .limit(20)
        .toArray()
    : [];

  return (
    <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">{t("home")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{t("title")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>

      {session?.user && (
        <div className="">
          <h2 className="text-xl">{t("myOrgs")}</h2>

          <Link
            href={"/orgs/new"}
            className="block rounded-lg bg-primary bg-linear-to-r p-4 m-4 text-secondary font-bold"
          >
            {t("ctaNewOrg")}
          </Link>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {userOrganizations.map((org, index) => (
              <Link
                href={`/orgs/${org._id}`}
                key={index}
                className="bg-linear-to-r from-blue-500 hover:from-blue-400 to-purple-500 hover:to-purple-400 text-white rounded-lg shadow-lg flex flex-row justify-between"
              >
                <div className="flex justify-between">
                  <Image
                    className="rounded-l-lg"
                    src={org.image}
                    height={100}
                    width={100}
                    alt={`Logo de l'organization ${org.name}`}
                  />
                  <div className="m-4">
                    <h3 className="text-lg font-bold mb-2">{org.name}</h3>
                    <p className="text-sm">{org.members[0]?.rank}</p>
                  </div>
                </div>
                <ArrowRightIcon className="h-6 w-6 m-4" />
              </Link>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="text-xl">{t("publicOrgs")}</h2>
        {organizations.length === 0 ? <p>{t("noPublicOrgs")}</p> : null}
        {organizations.map((org, index) => (
          <Link
            href={`/orgs/${org._id}`}
            key={index}
            className="bg-linear-to-r from-blue-500 hover:from-blue-400 to-purple-500 hover:to-purple-400 text-white rounded-lg shadow-lg flex flex-row justify-between"
          >
            <div className="flex justify-between">
              <Image
                className="rounded-l-lg aspect-square"
                src={org.image}
                height={100}
                width={100}
                alt={`Logo de l'organization ${org.name}`}
              />
              <div className="m-4">
                <h3 className="text-lg font-bold mb-2">{org.name}</h3>
                <p className="italic mb-2">{org.description}</p>
              </div>
            </div>
            <ArrowRightIcon className="h-6 w-6 m-4" />
          </Link>
        ))}
      </div>
    </div>
  );
}
