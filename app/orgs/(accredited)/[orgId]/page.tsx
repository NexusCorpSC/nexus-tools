import db from "@/lib/db";
import { JoinRequest, Organization } from "@/app/orgs/page";
import { ObjectId } from "bson";
import Image from "next/image";
import type { Metadata } from "next";
import { handleRemoveMember } from "@/app/orgs/actions";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { ReportMenu } from "@/components/report-menu";
import { EditIcon } from "lucide-react";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import {
  JoinLinkSection,
  JoinRequestsSection,
} from "@/app/orgs/(accredited)/[orgId]/components";
import { OrgPresenceSection } from "@/app/orgs/(accredited)/[orgId]/presence";
import { OrgValidationBanner } from "@/app/orgs/(accredited)/[orgId]/validation-banner";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ orgId: string }>;
}): Promise<Metadata> {
  const { orgId } = await params;
  const org = await db
    .db()
    .collection<Organization>("organizations")
    .findOne(
      { _id: orgId },
      { projection: { name: 1, description: 1, image: 1, tag: 1 } },
    );

  if (!org) {
    return { title: "Organisation introuvable" };
  }

  const description = org.description
    ? org.description.slice(0, 160)
    : `Découvrez l'organisation ${org.name} [${org.tag}] sur Nexus Tools.`;

  return {
    title: `${org.name} [${org.tag}]`,
    description,
    openGraph: {
      title: `${org.name} [${org.tag}] — Nexus Tools`,
      description,
      url: `https://tools.services.nexus/orgs/${orgId}`,
      images: org.image
        ? [{ url: org.image, alt: `Logo de ${org.name}` }]
        : undefined,
    },
  };
}

export default async function OrganizationPage({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const t = await getTranslations("Organizations");

  const { orgId } = await params;
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  const organizations = await db
    .db()
    .collection("organizations")
    .aggregate<
      Omit<Organization, "members"> & {
        members: {
          name: string;
          userId: ObjectId;
          rank: string;
          editor: boolean;
          avatar: string;
        }[];
      }
    >([
      { $match: { _id: orgId } },
      {
        $lookup: {
          from: "users",
          localField: "members.userId",
          foreignField: "_id",
          as: "users",
          pipeline: [{ $project: { name: 1, avatar: 1, _id: 1 } }],
        },
      },
      {
        $addFields: {
          members: {
            $map: {
              input: "$members",
              in: {
                $mergeObjects: [
                  "$$this",
                  {
                    $arrayElemAt: [
                      "$users",
                      { $indexOfArray: ["$users._id", "$$this.userId"] },
                    ],
                  },
                ],
              },
            },
          },
          users: "$$REMOVE",
        },
      },
    ])
    .toArray();
  const organization = organizations[0];

  // On ne signale pas sa propre organisation.
  const isMember = Boolean(
    session?.user &&
    organization?.members.some((member) =>
      member.userId.equals(session.user?.id),
    ),
  );
  const userIsEditor =
    session?.user &&
    organization?.members.some(
      (member) => member.userId.equals(session.user?.id) && member.editor,
    );

  type RequestWithUser = JoinRequest & { name: string; avatar?: string };
  const joinRequests: RequestWithUser[] = userIsEditor
    ? await db
        .db()
        .collection("joinRequests")
        .aggregate<RequestWithUser>([
          { $match: { orgId } },
          {
            $lookup: {
              from: "users",
              let: { userId: { $toObjectId: "$userId" } },
              pipeline: [
                {
                  $match: {
                    $expr: { $eq: ["$_id", "$$userId"] },
                  },
                },
                { $project: { name: 1, avatar: 1 } },
              ],
              as: "userInfo",
            },
          },
          {
            $addFields: {
              name: { $arrayElemAt: ["$userInfo.name", 0] },
              avatar: { $arrayElemAt: ["$userInfo.avatar", 0] },
              userInfo: "$$REMOVE",
            },
          },
        ])
        .toArray()
    : [];

  if (!organization) {
    return (
      <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/">{t("home")}</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink href="/orgs">Organisations</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Non trouvée</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <h1 className="tex-2xl">Organisation inexistante</h1>
      </div>
    );
  }

  return (
    <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">{t("home")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink href="/orgs">Organisations</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{organization.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <Image
        src={organization.image}
        alt={`Logo de l'organization ${organization.name}`}
        height={200}
        width={200}
        priority={true}
      />

      <div className="flex flex-row justify-between">
        <h1 className="text-2xl font-bold mb-4">
          {organization.name} [{organization.tag}]
        </h1>
        <div className="flex gap-2">
          {userIsEditor && (
            <Button variant="outline" asChild>
              <Link href={`/orgs/${organization._id}/edit`}>
                <EditIcon className="size-5" />
                Editer
              </Link>
            </Button>
          )}
          {!isMember && (
            <ReportMenu
              type="org"
              id={organization._id}
              name={`${organization.name} [${organization.tag}]`}
            />
          )}
        </div>
      </div>

      {userIsEditor && <OrgValidationBanner org={organization} />}

      {userIsEditor && (
        <>
          <JoinLinkSection orgId={orgId} />
          <hr />
          <JoinRequestsSection orgId={orgId} requests={joinRequests} />
        </>
      )}

      {session?.user &&
        organization.members.some((member) =>
          member.userId.equals(session.user?.id),
        ) && (
          <>
            <OrgPresenceSection orgId={orgId} />
            <hr />
          </>
        )}

      <div>
        <h2 className="text-xl font-semibold mb-2">{t("description")}</h2>
        <p className="text-lg">{organization.description}</p>
      </div>

      <hr />

      <div className="flex gap-2">
        <Button asChild>
          <Link href={`/orgs/${orgId}/inventory`}>Inventaire</Link>
        </Button>
        <Button asChild>
          <Link href={`/orgs/${orgId}/events`}>{t("events")}</Link>
        </Button>
        {session?.user &&
          organization.members.some((member) =>
            member.userId.equals(session.user?.id),
          ) && (
            <Button asChild>
              <Link href={`/orgs/${orgId}/job-board`}>Job Board</Link>
            </Button>
          )}
        <Link
          href={`/orgs/${orgId}/reps`}
          className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 h-9 px-4 py-2"
        >
          Réputations
        </Link>
      </div>

      <hr />

      {session?.user &&
        organization.members.some((member) =>
          member.userId.equals(session.user?.id),
        ) && (
          <div>
            <div className="flex justify-between">
              <h2 className="text-xl font-semibold mb-2">{t("members")}</h2>
              <Button>Invite member</Button>
            </div>
            <ul className="divide-y divide-gray-100">
              {organization.members.map((member, index) => (
                <li key={index} className="flex justify-between gap-x-6 py-5">
                  <div className="flex min-w-0 gap-x-4">
                    <Image
                      alt=""
                      src={member.avatar}
                      className="size-12 flex-none rounded-full bg-white/5"
                      height={50}
                      width={50}
                    />
                    <div className="min-w-0 flex-auto">
                      <p className="text-sm/6 font-semibold ">{member.name}</p>
                      <p className="mt-1 truncate text-xs/5 ">{member.rank}</p>
                    </div>
                  </div>
                  <div className="hidden shrink-0 sm:flex sm:flex-col sm:items-end">
                    {userIsEditor && (
                      <>
                        <form
                          action={handleRemoveMember}
                          style={{ display: "inline" }}
                        >
                          <input type="hidden" name="orgId" value={orgId} />
                          <input
                            type="hidden"
                            name="memberId"
                            value={member.userId.toString()}
                          />
                          <button className="text-red-500 hover:text-red-700">
                            {member.userId.equals(session.user?.id)
                              ? t("leaveOrg")
                              : t("kickMember")}
                          </button>
                        </form>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
    </div>
  );
}
