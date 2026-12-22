import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { BASE_POLICY } from "./lib/content-security-policy";

/**
 * En-têtes de sécurité, sur toutes les réponses. Les pages du site ne sont
 * jamais affichées dans le cadre d'un autre site (les vues MCP Apps sont des
 * ressources servies par `/mcp`, pas des pages) : `frame-ancestors 'none'`
 * ferme la porte au détournement de clic. Le micro reste permis au site
 * lui-même, pour la voix de Nexus Chat.
 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Content-Security-Policy",
    // Les pages reçoivent en plus la règle des scripts (`proxy.ts`).
    value: BASE_POLICY,
  },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), geolocation=(), payment=(), usb=(), microphone=(self), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // Le rastériseur des aperçus de plans côté serveur (`lib/plan-preview.ts`)
  // est un module natif : il se charge tel quel, sans passer par le bundler.
  serverExternalPackages: ["@resvg/resvg-js"],
  // Et il lit la police de l'interface sur le disque : la route MCP l'emporte,
  // avec la page compilée des vues MCP Apps (`npm run mcp:views`).
  outputFileTracingIncludes: {
    "/mcp": ["./app/fonts/*.woff", "./lib/mcp/views/dist/*.html"],
  },
  images: {
    // Chaque variante (source × largeur × format) transformée est facturée par
    // Vercel, et refaite à chaque expiration de son cache : le plus long de ce
    // délai et du Cache-Control de la source. Le blob storage annonce déjà un
    // mois ; on aligne les autres sources dessus au lieu des 4 h par défaut.
    minimumCacheTTL: 2_678_400,
    // Moins de largeurs possibles, ce sont moins de variantes par image et plus
    // de requêtes qui retombent sur une variante déjà en cache. Les 2048 et
    // 3840 px par défaut ne servaient qu'aux écrans 4K, au prix fort.
    deviceSizes: [640, 828, 1080, 1920],
    imageSizes: [32, 64, 128, 256, 384],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "gwgsmex5adyadzri.public.blob.vercel-storage.com",
        search: "",
        port: "",
      },
      // Illustrations des objets importés (scripts/import-catalogue.ts) quand
      // elles ne sont pas recopiées dans le blob storage.
      {
        protocol: "https",
        hostname: "media.robertsspaceindustries.com",
        port: "",
      },
      {
        protocol: "https",
        hostname: "media.starcitizen.tools",
        port: "",
      },
      {
        protocol: "https",
        hostname: "cdn.star-citizen.wiki",
        port: "",
      },
      {
        protocol: "https",
        hostname: "cstone.space",
        port: "",
        pathname: "/uifimages/**",
      },
      // Vignettes de la Galactapedia (pages /lore), servies en pleine taille
      // par RSI : quinze mégaoctets pour une liste d'articles.
      {
        protocol: "https",
        hostname: "cig-galactapedia-prod.s3.amazonaws.com",
        port: "",
        pathname: "/upload/**",
      },
      // Plans des véhicules (vues orthographiques de Fleetyards) quand ils ne
      // sont pas recopiés dans le blob storage. L'url publiée est une
      // redirection vers le stockage, que l'optimiseur suit.
      {
        protocol: "https",
        hostname: "api.fleetyards.net",
        port: "",
      },
      {
        protocol: "https",
        hostname: "storage.fltyrd.net",
        port: "",
      },
    ],
  },
  experimental: {
    agentUpgrade: "latest",
    serverActions: {
      bodySizeLimit: "3mb",
      allowedOrigins:
        process.env.NODE_ENV === "development"
          ? ["localhost:3000", process.env.DEV_URL ?? "localhost:3000"]
          : undefined,
    },
  },
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
