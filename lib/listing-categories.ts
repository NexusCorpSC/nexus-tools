/**
 * Les familles d'annonces de la marketplace. Les catégories viennent du
 * catalogue (texte libre, surtout en français, parfois en anglais) : on les
 * range dans une poignée de familles qui portent une icône et un libellé
 * traduit. Sans `server-only`, pour que les composants client s'en servent.
 */
export const LISTING_FAMILIES = [
  "shipWeapon",
  "fpsWeapon",
  "weaponGear",
  "armor",
  "shipComponent",
  "ship",
  "vehicle",
  "resource",
  "consumable",
  "electronics",
  "service",
  "other",
] as const;

export type ListingFamily = (typeof LISTING_FAMILIES)[number];

/** Le nom d'une catégorie, sans casse ni accents, pour la comparer. */
function normalize(category: string) {
  return category.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

const BY_CATEGORY: Record<string, ListingFamily> = {
  "arme de vaisseau": "shipWeapon",
  "ship weapon": "shipWeapon",
  "arme personnelle": "fpsWeapon",
  "personal weapon": "fpsWeapon",
  "accessoire d'arme": "weaponGear",
  munitions: "weaponGear",
  armure: "armor",
  armor: "armor",
  armour: "armor",
  "composant de vaisseau": "shipComponent",
  "ship component": "shipComponent",
  vaisseau: "ship",
  ship: "ship",
  "vehicule terrestre": "vehicle",
  "ground vehicle": "vehicle",
  electronique: "electronics",
  electronics: "electronics",
  alimentaire: "consumable",
  medical: "consumable",
  drogue: "consumable",
  vice: "consumable",
  animal: "consumable",
  seed: "consumable",
  agricole: "resource",
  alliage: "resource",
  carburant: "resource",
  chimique: "resource",
  commodity: "resource",
  dechets: "resource",
  explosif: "resource",
  ferraille: "resource",
  gaz: "resource",
  halogene: "resource",
  liquid: "resource",
  manufacture: "resource",
  "matieres premieres": "resource",
  mineral: "resource",
  minteral: "resource",
  metal: "resource",
  naturel: "resource",
  "non-metal": "resource",
  organique: "resource",
};

/** La famille d'une annonce : un service, ou d'après sa catégorie. */
export function listingFamily(listing: {
  type?: "OBJECT" | "SERVICE";
  category?: string | null;
}): ListingFamily {
  if (listing.type === "SERVICE") return "service";
  if (!listing.category) return "other";
  return BY_CATEGORY[normalize(listing.category)] ?? "other";
}
