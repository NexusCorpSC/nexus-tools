import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getItemDetails } from "@/lib/items";
import { hasPermission } from "@/lib/permissions";
import { ITEMS_EDIT_PERMISSION, type ItemDetails } from "@/types/items";
import { OpenContributionsBanner } from "@/app/contributions/open-banner";
import { ContestedBanner } from "@/components/report-menu";
import { getContested } from "@/lib/reports";
import { FicheCredits } from "@/components/fiche-credits";
import { recordView } from "@/lib/page-views";
import { ResourceView } from "./views/resource-view";
import { StandardView } from "./views/standard-view";
import { VehicleView } from "./views/vehicle-view";
import { WeaponView } from "./views/weapon-view";

/** Lu une fois par requête, pour les métadonnées et pour la page. */
const loadItem = cache(getItemDetails);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const item = await loadItem(slug);

  if (!item) {
    return { title: "Objet introuvable" };
  }

  const description =
    item.description?.slice(0, 160) ??
    `${item.name} — ${[item.category, item.subcategory].filter(Boolean).join(" › ")}`;

  return {
    title: item.name,
    description,
    alternates: { canonical: `/items/${item.slug}` },
    openGraph: {
      title: `${item.name} — Objets Nexus Tools`,
      description,
      url: `https://tools.services.nexus/items/${item.slug}`,
      images: item.imageUrl ? [{ url: item.imageUrl, alt: item.name }] : [],
    },
    twitter: {
      card: "summary_large_image",
      title: `${item.name} — Objets Nexus Tools`,
      description,
      images: item.imageUrl ? [item.imageUrl] : [],
    },
  };
}

/**
 * Each kind of object gets the fiche its data deserves: a vehicle is a
 * showcase, a weapon a firing dossier, a resource a trading sheet. They share
 * the same skeleton — the sections that are common live in `sections.tsx`.
 */
export default async function ItemDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const item = await loadItem(slug);

  if (!item) notFound();

  await recordView("item", item.slug);
  const [canEdit, contested, tr] = await Promise.all([
    hasPermission(ITEMS_EDIT_PERMISSION),
    getContested("item", item.slug),
    getTranslations("Reports"),
  ]);

  return (
    <>
      {contested.contested && (
        <ContestedBanner
          message={tr("contested")}
          className="mx-2 mt-2 max-w-7xl md:mx-auto"
        />
      )}
      <OpenContributionsBanner
        type="item"
        slug={item.slug}
        className="mx-2 mt-2 max-w-7xl md:mx-auto"
      />
      <ItemView item={item} canEdit={canEdit} />
      <div className="mx-2 mb-2 max-w-7xl md:mx-auto">
        <FicheCredits type="item" slug={item.slug} />
      </div>
    </>
  );
}

function ItemView({ item, canEdit }: { item: ItemDetails; canEdit: boolean }) {
  switch (item.kind) {
    case "vehicle":
      return <VehicleView item={item} canEdit={canEdit} />;
    case "weapon":
      return <WeaponView item={item} canEdit={canEdit} />;
    case "resource":
      return <ResourceView item={item} canEdit={canEdit} />;
    default:
      return <StandardView item={item} canEdit={canEdit} />;
  }
}
