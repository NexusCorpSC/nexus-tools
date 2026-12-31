import { getTranslations } from "next-intl/server";
import { ListLink } from "@/components/list-link";
import { Button } from "@/components/ui/button";

/** Affichée par `notFound()` : la réponse part alors avec un vrai statut 404. */
export default async function NotFound() {
  const t = await getTranslations("Crafting");

  return (
    <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <h1 className="text-2xl font-bold">{t("Blueprints.notFound")}</h1>
      <Button asChild variant="outline">
        <ListLink href="/crafting/blueprints">{t("Blueprints.backToBlueprints")}</ListLink>
      </Button>
    </div>
  );
}
