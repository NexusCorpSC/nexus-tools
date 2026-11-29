import type { MetadataRoute } from "next";

/**
 * Ce que les robots n'ont pas à parcourir : les pages liées à un compte, les
 * formulaires de contribution, les API, et les recherches, dont les
 * combinaisons de paramètres sont sans fin. Les fiches et les listes, elles,
 * restent ouvertes : c'est par elles que le site est trouvé.
 *
 * Un chemin de `robots.txt` vaut pour tout ce qui commence par lui. Là où une
 * fiche pourrait porter un nom qui commence pareil (`/items/compare-…`,
 * `/…/edit-…`), `exact` n'écarte que la page elle-même.
 */
function exact(path: string): string[] {
  return [`${path}$`, `${path}?`, `${path}/`];
}

const PRIVATE_PATHS = [
  "/admin",
  "/api/",
  "/mcp",
  "/auth/",
  "/login",
  "/oauth/",
  "/desktop/",
  "/chat",
  "/settings",
  "/profile",
  "/contributions",
  "/inventory",
  "/notes",
  "/marqueurs",
  "/demandes",
  "/e/",
  ...exact("/lieux/prives"),
  ...exact("/lieux/proposer"),
  ...exact("/items/proposer"),
  ...exact("/items/compare"),
  ...exact("/timeline/nouveau"),
  "/shopping/cart",
  "/shopping/my-orders",
  "/shopping/sell",
  "/shops/*/bo",
  "/orgs/*/join/",
  "/squads/plans/",
  ...exact("/*/new"),
  ...exact("/*/contribuer"),
  ...exact("/*/modifier"),
  ...exact("/*/edit"),
  ...exact("/*/manage"),
  "/*?*q=",
];

/**
 * Les robots qui collectent pour entraîner des modèles d'IA : ils ne ramènent
 * aucun visiteur et pesaient à eux seuls plus d'un dixième du trafic.
 *
 * Les assistants qui lisent une page à la demande d'un utilisateur, ou pour
 * citer le site dans une réponse (OAI-SearchBot, ChatGPT-User, Claude-User,
 * Claude-SearchBot, PerplexityBot, Perplexity-User…), ne sont pas dans cette
 * liste : ils suivent la règle générale, comme les moteurs de recherche.
 */
const AI_TRAINING_BOTS = [
  "GPTBot",
  "ClaudeBot",
  "anthropic-ai",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Amazonbot",
  "Bytespider",
  "meta-externalagent",
  "FacebookBot",
  "cohere-training-data-crawler",
  "cohere-ai",
  "Diffbot",
  "omgili",
  "omgilibot",
  "ImagesiftBot",
  "AI2Bot",
  "PanguBot",
  "Timpibot",
  "Kangaroo Bot",
  "img2dataset",
];

/** Les outils d'analyse SEO : beaucoup de requêtes, aucun lecteur. */
const SEO_TOOL_BOTS = [
  "SemrushBot",
  "SemrushBot-SA",
  "SERankingBacklinksBot",
  "SeRanking",
  "AhrefsBot",
  "MJ12bot",
  "DotBot",
  "DataForSeoBot",
  "BLEXBot",
  "Barkrowler",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
      { userAgent: [...AI_TRAINING_BOTS, ...SEO_TOOL_BOTS], disallow: "/" },
    ],
    sitemap: "https://tools.services.nexus/sitemap.xml",
  };
}
