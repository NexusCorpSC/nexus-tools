import type { MetadataRoute } from "next";
import { listSitemapEntries } from "@/lib/sitemap";

const BASE_URL = "https://tools.services.nexus";

// Les fiches viennent de la base, en cache un jour (`lib/sitemap.ts`) : le
// sitemap se calcule à la demande, pas au build, qui n'a pas à joindre la base.
export const dynamic = "force-dynamic";

/** Les pages fixes du site : les outils et les listes. */
function staticPages(): MetadataRoute.Sitemap {
  return [
    {
      url: "https://tools.services.nexus/",
      changeFrequency: "yearly",
      priority: 1,
    },
    {
      url: "https://tools.services.nexus/about",
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: "https://tools.services.nexus/cgu",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: "https://tools.services.nexus/privacy",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: "https://tools.services.nexus/developers",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/missions",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/shopping",
      changeFrequency: "daily",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/crafting",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/crafting/blueprints",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/items",
      changeFrequency: "weekly",
      priority: 0.6,
    },
    {
      url: "https://tools.services.nexus/lieux",
      changeFrequency: "weekly",
      priority: 0.6,
    },
    {
      url: "https://tools.services.nexus/lore",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/industry",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/industry/refine",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/industry/cargo",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/industry/radar",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/industry/aaron-halo",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/saut-quantique",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/reps",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/notes",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/squads",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/orgs",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/events",
      changeFrequency: "daily",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/timeline",
      changeFrequency: "weekly",
      priority: 0.6,
    },
    {
      url: "https://tools.services.nexus/starmap",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/missions/factions",
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: "https://tools.services.nexus/classement",
      changeFrequency: "weekly",
      priority: 0.3,
    },
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = await listSitemapEntries();
  return [
    ...staticPages(),
    ...entries.map((entry) => ({
      url: `${BASE_URL}${entry.path}`,
      ...(entry.lastModified && { lastModified: entry.lastModified }),
    })),
  ];
}
