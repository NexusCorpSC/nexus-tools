import "server-only";
import { cookies } from "next/headers";
import { isNewYearSeason } from "@/lib/new-year";

/** Posé quand le visiteur a éteint l'habillage de saison (pied de page). */
export const SEASON_COOKIE = "nexus-season";

export type SeasonState = {
  /** Un habillage est proposé en ce moment. */
  available: boolean;
  /** Il est affiché : proposé, et pas éteint par le visiteur. */
  active: boolean;
  /** L'heure du serveur, pour le premier affichage du compte à rebours. */
  now: number;
};

export async function getSeason(): Promise<SeasonState> {
  const now = Date.now();
  const available = isNewYearSeason(now);
  const active =
    available && (await cookies()).get(SEASON_COOKIE)?.value !== "off";
  return { available, active, now };
}
