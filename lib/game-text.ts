/**
 * Les textes de mission gardent les emplacements que le jeu remplit au moment
 * d'afficher le contrat : « Bounty Issued For [TargetName|Last] », « Head to
 * [Location|Address] ». Le nom réel change à chaque partie et n'est dans
 * aucune source : on dit au moins de quoi il s'agit, en clair, « [target] ».
 *
 * À l'affichage seulement (pages, API, outils MCP) : la base garde le texte
 * du jeu, que les imports comparent et que la recherche parcourt.
 */
const PLACEHOLDER = /\[([A-Za-z][\w ]*(?:\|[\w ]+)*)\]/g;

/** Un nom sans séparateur ni majuscule intérieure n'est remplacé que s'il est ici : le reste peut être du texte. */
const SINGLE_WORDS = new Set([
  "location", "destination", "ship", "system", "creature", "title", "item",
  "dropoff", "pickup", "contractor", "target", "client", "cargo", "reward",
]);
/** Ce que le jeu demande de la valeur (son adresse, son nom…), pas la valeur. */
const MODIFIERS = new Set([
  "address", "name", "last", "first", "target", "listall", "full",
]);
/** Des noms propres du jeu, qu'une majuscule intérieure ferait prendre pour un emplacement. */
const PROPER = new Set(["xenothreat", "ninetails"]);
/** « NearbyLocation » : « nearby location » ; « MaxSCUSize » : « max scu size ». */
const spaced = (name: string) =>
  name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
const NAMES: Record<string, string> = {
  targetname: "target",
  nearbylocation: "nearby location",
  scripamount: "scrip amount",
};

function readable(raw: string): string | null {
  const [head, ...rest] = raw.split("|").map((part) => part.trim());
  // « Contractor|SignOff » : ce que dit le commanditaire, pas son nom.
  const name = head.toLowerCase() === "contractor" && rest[0] ? rest[0] : head;
  // Le numéro d'un emplacement (« Dropoff2 ») ne dit rien au joueur.
  const bare = name.replace(/\d+$/, "").replace(/_\w*$/, "").trim();
  const key = bare.toLowerCase();
  const placeholder =
    rest.length > 0 ||
    name.includes("_") ||
    SINGLE_WORDS.has(key) ||
    (/[a-z][A-Z]/.test(bare) && !PROPER.has(key));
  if (!placeholder) return null;
  const words = NAMES[key] ?? spaced(bare);
  const detail = rest.at(-1);
  if (
    detail &&
    name === head &&
    !MODIFIERS.has(detail.toLowerCase()) &&
    /^[A-Za-z]+$/.test(detail)
  ) {
    return `${words} ${spaced(detail)}`;
  }
  return words;
}

export function readableGameText(text: string): string {
  return text
    .replace(PLACEHOLDER, (whole, raw: string) => {
      const words = readable(raw);
      return words ? `[${words}]` : whole;
    })
    .replace(/<None>/gi, "")
    .replace(/[ \t]+$/gm, "")
    .trim();
}

/**
 * Le titre et la description d'une mission, lisibles. Une description qui
 * n'est qu'un emplacement (« [Contractor|BountyDescription] ») ne dit rien :
 * elle est vidée.
 */
export function readableMission<T extends object>(mission: T): T {
  const { title, description } = mission as {
    title?: unknown;
    description?: unknown;
  };
  return {
    ...mission,
    ...(typeof title === "string" && { title: readableGameText(title) }),
    ...(typeof description === "string" && {
      description: /^\s*\[[^\]]*\]\s*$/.test(description)
        ? ""
        : readableGameText(description),
    }),
  };
}
