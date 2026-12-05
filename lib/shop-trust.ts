import "server-only";

import { unstable_cache } from "next/cache";
import db from "@/lib/db";
import type { OrderEntry, OrderStatus } from "@/lib/shop-orders";

/**
 * Les chiffres de confiance d'un magasin, calculés depuis ses commandes (pas
 * d'avis) : combien de commandes remises, en combien de temps il répond en
 * général, et quelle part des commandes confirmées finit remise.
 */
export type ShopTrust = {
  /** Commandes remises, depuis toujours. */
  delivered: number;
  /** Délai médian de la première réponse du magasin, en minutes. */
  responseMinutes?: number;
  /** Part des commandes confirmées qui ont été remises, de 0 à 1. */
  handoverRate?: number;
};

/** En dessous, un délai ou un taux dirait plus du hasard que du magasin. */
export const MIN_TRUST_SAMPLE = 3;

/** La fenêtre des délais de réponse : le magasin d'il y a deux ans compte peu. */
const RESPONSE_WINDOW_DAYS = 180;

const CONFIRMED_ONCE: OrderStatus[] = ["CONFIRMED", "ACCEPTED", "READY"];

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Les chiffres bougent au fil des commandes : un quart d'heure de retard suffit. */
const TRUST_CACHE_SECONDS = 900;

/**
 * Les chiffres de confiance de plusieurs magasins, en une requête, gardés un
 * quart d'heure en cache : la vitrine les affiche à chaque visite.
 */
export async function getShopTrust(
  shopIds: string[],
): Promise<Map<string, ShopTrust>> {
  if (shopIds.length === 0) return new Map();
  const ids = [...new Set(shopIds)].sort();
  const entries = await unstable_cache(
    () => computeShopTrust(ids),
    ["shop-trust", ...ids],
    { revalidate: TRUST_CACHE_SECONDS },
  )();
  return new Map(entries);
}

async function computeShopTrust(
  shopIds: string[],
): Promise<[string, ShopTrust][]> {
  const result = new Map<string, ShopTrust>();
  for (const id of shopIds) result.set(id, { delivered: 0 });

  const since = new Date(
    Date.now() - RESPONSE_WINDOW_DAYS * 24 * 3600 * 1000,
  ).toISOString();
  const rows = await db
    .db()
    .collection("shopOrders")
    .aggregate<{
      shopId: string;
      status: OrderStatus;
      createdAt: string;
      firstSeller?: OrderEntry;
      confirmed: boolean;
      hasTimeline: boolean;
    }>([
      { $match: { shopId: { $in: shopIds } } },
      {
        $project: {
          _id: 0,
          shopId: 1,
          status: 1,
          createdAt: 1,
          hasTimeline: { $isArray: "$timeline" },
          firstSeller: {
            $first: {
              $filter: {
                input: { $ifNull: ["$timeline", []] },
                cond: { $eq: ["$$this.role", "seller"] },
              },
            },
          },
          // Une commande remise ou refusée a-t-elle été confirmée avant ?
          confirmed: {
            $anyElementTrue: [
              {
                $map: {
                  input: { $ifNull: ["$timeline", []] },
                  in: { $in: ["$$this.status", CONFIRMED_ONCE] },
                },
              },
            ],
          },
        },
      },
    ])
    .toArray();

  const responses = new Map<string, number[]>();
  const confirmed = new Map<string, { total: number; delivered: number }>();
  for (const row of rows) {
    const trust = result.get(row.shopId);
    if (!trust) continue;
    if (row.status === "DELIVERED") trust.delivered += 1;

    if (row.firstSeller && row.createdAt >= since) {
      const minutes =
        (Date.parse(row.firstSeller.at) - Date.parse(row.createdAt)) / 60000;
      if (Number.isFinite(minutes) && minutes >= 0) {
        const list = responses.get(row.shopId) ?? [];
        list.push(minutes);
        responses.set(row.shopId, list);
      }
    }

    // Seules les commandes closes après confirmation comptent pour le taux :
    // une demande refusée d'emblée ne dit rien de la parole tenue. Les
    // commandes d'avant le fil n'en disent rien non plus : on ne saurait pas
    // si un refus suivait une confirmation, elles fausseraient le taux.
    const closed = row.status === "DELIVERED" || row.status === "REFUSED";
    if (row.hasTimeline && closed && row.confirmed) {
      const entry = confirmed.get(row.shopId) ?? { total: 0, delivered: 0 };
      entry.total += 1;
      if (row.status === "DELIVERED") entry.delivered += 1;
      confirmed.set(row.shopId, entry);
    }
  }

  for (const [shopId, trust] of result) {
    const times = responses.get(shopId) ?? [];
    if (times.length >= MIN_TRUST_SAMPLE) {
      trust.responseMinutes = Math.round(median(times));
    }
    const rate = confirmed.get(shopId);
    if (rate && rate.total >= MIN_TRUST_SAMPLE) {
      trust.handoverRate = rate.delivered / rate.total;
    }
  }
  return [...result];
}

/** Le délai de réponse en clair et arrondi : « ~2 h », « ~15 min », « ~3 j ». */
export function responseDelayParts(minutes: number): {
  unit: "minute" | "hour" | "day";
  value: number;
} {
  if (minutes < 60) {
    return { unit: "minute", value: Math.max(5, Math.round(minutes / 5) * 5) };
  }
  if (minutes < 48 * 60) {
    return { unit: "hour", value: Math.round(minutes / 60) };
  }
  return { unit: "day", value: Math.round(minutes / (24 * 60)) };
}
