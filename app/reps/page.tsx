import Link from "next/link";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { getTranslations } from "next-intl/server";
import { getFactions, getPlayerReputations } from "@/lib/reputations";
import { FactionsList } from "@/app/reps/components/factions-list";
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
  title: "Réputations",
  description:
    "Centralisez et suivez les réputations de faction de vos membres Star Citizen. Partagez votre progression avec votre guilde.",
  openGraph: {
    title: "Réputations — Nexus Tools",
    description:
      "Suivez les niveaux de réputation de faction pour vous et vos équipiers Star Citizen.",
    url: "https://tools.services.nexus/reps",
  },
};

export default async function ReputationPage() {
  const t = await getTranslations("Reputations");

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user?.id) {
    return (
      <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
        <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>

        <p>{t("connectToUse")}</p>

        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/login?callbackUrl=%2Freps" rel="nofollow">
              {t("signIn")}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/">{t("backToHome")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  const factions = await getFactions();

  if (factions.length === 0) {
    return (
      <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
        <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>

        <p>{t("noFactions")}</p>
      </div>
    );
  }

  const playerReputation = await getPlayerReputations(session.user.id);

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

      <div className="flex max-w-2xl flex-col gap-1.5">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-[15px] leading-relaxed text-white/75">
          {t("selectCurrentLevelInstructions")}
        </p>
      </div>

      <FactionsList factions={factions} playerReputation={playerReputation} />
    </div>
  );
}
