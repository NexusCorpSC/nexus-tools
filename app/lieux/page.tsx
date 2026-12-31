import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PlusIcon } from "@heroicons/react/24/outline";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/lib/permissions";
import { PLACES_EDIT_PERMISSION } from "@/types/places";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { PlacesBrowser } from "./components";

export const metadata: Metadata = {
  title: "Lieux",
  description:
    "Tous les lieux du 'verse : villes, stations, avant-postes et les lieux qu'ils contiennent, avec leurs services, leurs magasins et leurs plans.",
  openGraph: {
    title: "Lieux — Nexus Tools",
    description:
      "Villes, stations et avant-postes du 'verse : services, magasins et plans.",
    url: "https://tools.services.nexus/lieux",
  },
};

export default async function PlacesPage() {
  const t = await getTranslations("Places");
  const tPrivate = await getTranslations("PrivatePlaces");
  const canEdit = await hasPermission(PLACES_EDIT_PERMISSION);
  const session = await auth.api.getSession({ headers: await headers() });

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

      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="mb-1 text-2xl font-bold">{t("title")}</h1>
          <p className="text-nexus">{t("header")}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {canEdit && (
            <Button asChild size="sm">
              <Link href="/admin/lieux/new">
                <PlusIcon className="mr-1.5 size-4" />
                {t("Admin.newPlaceButton")}
              </Link>
            </Button>
          )}
          {/* Public (une contribution) ou privé : le formulaire le demande. */}
          <Button asChild size="sm" variant="outline">
            <Link
              href={canEdit ? "/lieux/proposer?prive=1" : "/lieux/proposer"}
            >
              <PlusIcon className="mr-1.5 size-4" />
              {canEdit ? tPrivate("addPrivateButton") : tPrivate("addTitle")}
            </Link>
          </Button>
        </div>
      </div>

      <Suspense>
        <PlacesBrowser signedIn={Boolean(session?.user)} />
      </Suspense>

      <p className="text-xs text-nexus">{t("footnote")}</p>

      <p className="text-xs text-nexus">
        Images retrieved from various incredible tools such as{" "}
        <Link
          href="https://starcitizen.tools/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Star Citizen Tools
        </Link>
        .
      </p>
    </div>
  );
}
