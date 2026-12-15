import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getBlueprintBySlug, searchBlueprints } from "@/lib/crafting";
import { getWikeloTradesForBlueprint } from "@/lib/wikelo";
import { mdLink, READ_ONLY, siteUrl, toolError, toolResult } from "../format";
import { wikeloTradeData, wikeloTradeSchema, wikeloTradeText } from "./wikelo";
import {
  QUALITY_MAX,
  QUALITY_MIN,
  clampQuality,
  combineEffects,
  componentMinQuality,
  craftedStatValue,
  formatQualities,
  hasQualityModifiers,
  percentDelta,
  presetQuality,
} from "@/lib/blueprint-quality";

const blueprintPath = (slug: string) => `/crafting/blueprints/${slug}`;

const blueprintSummary = z.object({
  slug: z.string(),
  name: z.string(),
  category: z.string().optional(),
  url: z.string(),
});

const blueprintDetails = blueprintSummary.extend({
  subcategory: z.string().optional(),
  description: z.string().optional(),
  obtention: z.string().optional(),
  tier: z.number().optional(),
  craftingTimeSeconds: z.number().optional(),
  imageUrl: z.string().optional(),
  recipe: z
    .array(
      z.object({
        component: z.string(),
        options: z.array(
          z.object({
            name: z.string(),
            quantity: z.number(),
            unit: z.string().optional(),
            minQuality: z.number().optional(),
          }),
        ),
        qualityEffects: z
          .array(
            z.object({
              property: z.string(),
              label: z.string(),
              betterWhen: z.enum(["higher", "lower", "neutral"]).optional(),
              mode: z
                .enum(["multiplier", "additive"])
                .describe(
                  "multiplier: the base value is multiplied; additive: a whole number is added",
                ),
              segments: z
                .array(
                  z.object({
                    fromQuality: z.number(),
                    toQuality: z.number(),
                    atStart: z.number(),
                    atEnd: z.number(),
                  }),
                )
                .describe("Piecewise linear curve, material quality 0-1000"),
            }),
          )
          .optional()
          .describe(
            "How this slot's material quality changes the crafted item",
          ),
      }),
    )
    .optional(),
  qualitySimulation: z
    .object({
      qualities: z.array(
        z.object({ component: z.string(), quality: z.number() }),
      ),
      stats: z
        .array(
          z.object({
            stat: z.string(),
            fireMode: z.string().optional(),
            base: z.number(),
            modified: z.number(),
            changePercent: z.number().optional(),
            unit: z.string().optional(),
          }),
        )
        .describe("Crafted item stats with a known base value"),
      effects: z
        .array(
          z.object({
            property: z.string(),
            label: z.string(),
            mode: z.enum(["multiplier", "additive"]),
            value: z.number().describe("Total multiplier, or total added"),
          }),
        )
        .describe(
          "Total effect per property, all slots together (changes of several slots add up)",
        ),
      url: z
        .string()
        .describe("The simulator on the site with these qualities"),
    })
    .optional(),
  statistics: z
    .record(
      z.string(),
      z.object({
        value: z.union([z.string(), z.number()]),
        unit: z.string().optional(),
      }),
    )
    .optional(),
  wikeloTrades: z
    .array(wikeloTradeSchema)
    .optional()
    .describe("Wikelo trades that give this blueprint"),
});

export function registerBlueprintTools(server: McpServer) {
  server.registerTool(
    "search_blueprints",
    {
      title: "Search for a blueprint",
      description:
        "Search for up to 3 crafting blueprints with a generic query (fuzzy on the name) and return their slugs and full names to use with other tools.",
      inputSchema: z.object({
        query: z.string().min(1).describe("Part of the blueprint name"),
      }),
      outputSchema: z.object({
        query: z.string(),
        results: z.array(blueprintSummary),
      }),
      annotations: READ_ONLY,
    },
    async ({ query }) => {
      const blueprints = await searchBlueprints(query, { fuzzy: true });
      const results = blueprints.map((bp) => ({
        slug: bp.slug,
        name: bp.name,
        category: bp.category || undefined,
        url: siteUrl(blueprintPath(bp.slug)),
      }));
      return toolResult(
        { query, results },
        `You searched for: ${query}\n\nFound ${results.length} blueprints:\n` +
          results
            .map(
              (bp) =>
                `- ${bp.name} (slug: ${bp.slug}) (link: ${mdLink(bp.name, blueprintPath(bp.slug))})`,
            )
            .join("\n"),
      );
    },
  );

  server.registerTool(
    "get_blueprint_by_slug",
    {
      title: "Get blueprint details by slug",
      description:
        "Retrieve detailed information about a blueprint, recipe, obtention, statistics, the Wikelo trades that give it, ... using its slug. Recipe slots list how their material quality (0-1000) changes the crafted item; pass `qualities` to simulate the crafted item's stats for given material qualities.",
      inputSchema: z.object({
        slug: z.string().min(1).describe("Slug returned by search_blueprints"),
        qualities: z
          .array(z.number().int().min(QUALITY_MIN).max(QUALITY_MAX))
          .max(20)
          .optional()
          .describe(
            "Material quality (0-1000) for each recipe slot, in recipe order, to simulate the crafted item's stats. Default: 500 for each slot (never below the slot's minimum quality).",
          ),
      }),
      outputSchema: blueprintDetails,
      annotations: READ_ONLY,
    },
    async ({ slug, qualities: wanted }) => {
      const blueprint = await getBlueprintBySlug(slug);
      if (!blueprint) {
        return toolError(`No blueprint found with slug: ${slug}`);
      }
      const wikeloTrades = await getWikeloTradesForBlueprint(blueprint.slug);
      const components = blueprint.recipe?.components ?? [];
      if (wanted && wanted.length !== components.length) {
        return toolError(
          `This blueprint has ${components.length} recipe slot(s) (${components.map((c) => c.name).join(", ")}): give one quality per slot, in that order.`,
        );
      }
      const qualities = components.map((component, index) =>
        wanted
          ? Math.max(
              componentMinQuality(component),
              clampQuality(wanted[index]),
            )
          : presetQuality("base", component),
      );
      const simulated = hasQualityModifiers(blueprint.recipe);
      const effects = combineEffects(components, qualities);
      const qualitySimulation = simulated
        ? {
            qualities: components.map((component, index) => ({
              component: component.name,
              quality: qualities[index],
            })),
            stats: (blueprint.recipe?.craftedStats ?? []).map((stat) => {
              const modified = craftedStatValue(stat, effects);
              const change = percentDelta(stat.value, modified);
              return {
                stat: stat.id,
                fireMode: stat.group,
                base: stat.value,
                modified: Math.round(modified * 10_000) / 10_000,
                changePercent:
                  change === null ? undefined : Math.round(change * 100) / 100,
                unit: stat.unit,
              };
            }),
            effects: [...effects.values()].map((effect) => ({
              property: effect.key,
              label: effect.label,
              mode: effect.mode,
              value: Math.round(effect.value * 10_000) / 10_000,
            })),
            url: siteUrl(
              `${blueprintPath(blueprint.slug)}?q=${formatQualities(qualities)}`,
            ),
          }
        : undefined;
      const details: z.infer<typeof blueprintDetails> = {
        slug: blueprint.slug,
        name: blueprint.name,
        category: blueprint.category || undefined,
        url: siteUrl(blueprintPath(blueprint.slug)),
        subcategory: blueprint.subcategory || undefined,
        description: blueprint.description || undefined,
        obtention: blueprint.obtention || undefined,
        tier: blueprint.tier,
        craftingTimeSeconds:
          blueprint.recipe?.craftingTime ?? blueprint.craftingTime,
        imageUrl: blueprint.imageUrl || undefined,
        recipe: blueprint.recipe?.components.map((component) => ({
          component: component.name,
          options: component.options.map((option) => ({
            name: option.name,
            quantity: option.quantity,
            unit: option.unit,
            minQuality: option.minQuality,
          })),
          qualityEffects: component.modifiers?.length
            ? component.modifiers.map((modifier) => ({
                property: modifier.key,
                label: modifier.label,
                betterWhen: modifier.betterWhen,
                mode: modifier.mode,
                segments: modifier.segments.map((segment) => ({
                  fromQuality: segment.from,
                  toQuality: segment.to,
                  atStart: segment.start,
                  atEnd: segment.end,
                })),
              }))
            : undefined,
        })),
        qualitySimulation,
        statistics: blueprint.statistics,
        wikeloTrades: wikeloTrades.length
          ? wikeloTrades.map(wikeloTradeData)
          : undefined,
      };
      const wikelo = wikeloTrades.length
        ? "\nWikelo trades giving this blueprint:\n" +
          wikeloTrades.map(wikeloTradeText).join("\n")
        : "";
      const recipe = details.recipe?.length
        ? "\nRecipe:\n" +
          details.recipe
            .map(
              (component) =>
                `- ${component.component}: ` +
                component.options
                  .map(
                    (option) =>
                      `${option.quantity}${option.unit ? ` ${option.unit}` : ""} ${option.name}` +
                      (option.minQuality
                        ? ` (quality ≥ ${option.minQuality})`
                        : ""),
                  )
                  .join(" or "),
            )
            .join("\n")
        : "";
      const quality = qualitySimulation
        ? "\nMaterial quality simulation (" +
          qualitySimulation.qualities
            .map((slot) => `${slot.component} ${slot.quality}`)
            .join(", ") +
          "):\n" +
          [
            ...qualitySimulation.stats.map(
              (stat) =>
                `- ${stat.fireMode ? `${stat.fireMode} ` : ""}${stat.stat}: ${stat.base} → ${stat.modified}${stat.unit ? ` ${stat.unit}` : ""}` +
                (stat.changePercent !== undefined
                  ? ` (${stat.changePercent > 0 ? "+" : ""}${stat.changePercent}%)`
                  : ""),
            ),
            ...qualitySimulation.effects.map(
              (effect) =>
                `- ${effect.label}: ` +
                (effect.mode === "additive"
                  ? `${effect.value > 0 ? "+" : ""}${effect.value}`
                  : `×${effect.value}`),
            ),
          ].join("\n") +
          `\nSimulator: ${qualitySimulation.url}`
        : "";
      return toolResult(
        details,
        `Blueprint Details:\nName: ${blueprint.name}\nCategory: ${blueprint.category}\nSubcategory: ${blueprint.subcategory}\nObtained from: ${blueprint.obtention || "No information about how to get this blueprint."}\nDescription: ${blueprint.description}${recipe}${quality}${wikelo}\nLink with details: ${mdLink(blueprint.name, blueprintPath(blueprint.slug))}\n${blueprint.imageUrl ? `Image: ![${blueprint.name}](${blueprint.imageUrl})` : ""}`,
      );
    },
  );
}
