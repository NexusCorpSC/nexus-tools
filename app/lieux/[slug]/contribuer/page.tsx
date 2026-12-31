import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getPlaceBySlug, getPlaceDetails } from "@/lib/places";
import { getItemNames } from "@/lib/items";
import { PlaceForm } from "@/app/admin/lieux/components/place-form";
import { ContributionNotice } from "@/app/contributions/notice";
import {
  openEditOn,
  requireContributor,
  resumableContribution,
} from "@/app/contributions/session";
import { PlaceBreadcrumb } from "../sections";
import { DIRECT_EDIT_LEVEL, POINTS, RENAME_LEVEL } from "@/types/contributions";
import type { Place } from "@/types/places";

export const metadata: Metadata = {
  title: "Proposer une modification",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Proposer une modification d'un lieu. Le formulaire est celui de l'admin, en
 * mode contribution ; `?c=` reprend une proposition encore ouverte.
 */
export default async function ContributePlacePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ c?: string }>;
}) {
  const { slug } = await params;
  const { c } = await searchParams;
  const { userId, standing } = await requireContributor(
    `/lieux/${slug}/contribuer${c ? `?c=${c}` : ""}`,
  );

  const place = await getPlaceDetails(slug);
  if (!place) notFound();

  // Un lien `?c=` périmé (publiée, refusée) retombe sur la correction encore
  // ouverte, s'il y en a une : sinon l'envoi la remplacerait à l'aveugle.
  const resumed =
    (await resumableContribution(c, userId, "placeEdit", slug)) ??
    (await openEditOn(userId, "placeEdit", slug));
  const initial = resumed?.proposal as Partial<Place> | undefined;
  // Un déplacement repris : la proposition ne garde que le slug du parent.
  const movedTo =
    initial?.parentSlug && initial.parentSlug !== place.parentSlug
      ? initial.parentSlug
      : undefined;
  const [t, itemNames, proposedParent] = await Promise.all([
    getTranslations("Contributions.Form"),
    getItemNames([
      ...new Set([...(place.soldItems ?? []), ...(initial?.soldItems ?? [])]),
    ]),
    movedTo ? getPlaceBySlug(movedTo) : null,
  ]);

  return (
    <div className="m-2 mx-auto max-w-3xl space-y-6 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <PlaceBreadcrumb
        ancestors={[...place.ancestors, place]}
        name={t("editPlaceCrumb")}
      />
      <div className="space-y-2">
        <h1 className="text-2xl font-bold">
          {t("editPlaceTitle", { name: place.name })}
        </h1>
        <ContributionNotice
          standing={standing}
          // Un déplacement sous le niveau 4 passe toujours en relecture.
          direct={
            standing.level >= DIRECT_EDIT_LEVEL &&
            !(movedTo && standing.level < RENAME_LEVEL)
          }
          points={POINTS.edit}
          resumed={resumed}
        />
      </div>

      <PlaceForm
        place={place}
        parentName={proposedParent?.name ?? movedTo ?? place.parentName}
        itemNames={itemNames}
        contribution={{
          mode: "edit",
          canRename: standing.level >= RENAME_LEVEL,
          contributionId: resumed?.id,
          initial,
          source: resumed?.source,
          gameVersion: resumed?.gameVersion,
        }}
      />

      <p className="text-xs text-muted-foreground">
        {t("imagesElsewhere")}{" "}
        <Link href={`/lieux/${place.slug}`} className="text-nexus underline">
          {t("backToPlace")}
        </Link>
      </p>
    </div>
  );
}
