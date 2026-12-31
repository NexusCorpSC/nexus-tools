import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { listLendablePlans, listPlaceGroups } from "@/lib/places";
import { PlanGroups } from "../components/plan-groups";

export const metadata: Metadata = {
  title: "Admin — Plans partagés",
  description: "Rapprocher les lieux qui se ressemblent pour partager un plan.",
  robots: { index: false, follow: false },
};

/**
 * Les groupes sont calculés sur le serveur et rendus d'un bloc : ils tiennent
 * en quelques dizaines de lignes pour tout le catalogue, et une route d'API
 * publique n'apporterait rien qu'un `router.refresh()` ne fasse déjà.
 */
export default async function SharedPlansPage() {
  const t = await getTranslations("Places.Admin");
  const [groups, lendable] = await Promise.all([
    listPlaceGroups(),
    listLendablePlans(),
  ]);

  return (
    <div className="flex min-h-screen justify-center px-4 py-12">
      <div className="w-full max-w-5xl space-y-6 rounded-2xl border border-nexus-accent/20 bg-nexus-panel/70 p-8 shadow-xl shadow-black/20 backdrop-blur-sm">
        <div>
          <h1 className="text-2xl font-bold text-nexus-bright">
            {t("sharedTitle")}
          </h1>
          <p className="mt-1 text-nexus-accent/80">{t("sharedHeader")}</p>
        </div>

        <PlanGroups groups={groups} lendable={lendable} />

        <div className="flex gap-2 border-t border-nexus-accent/15 pt-4">
          <Button asChild variant="outline">
            <Link href="/admin/lieux">{t("backToPlaces")}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
