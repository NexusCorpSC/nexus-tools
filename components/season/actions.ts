"use server";

import { cookies } from "next/headers";
import { SEASON_COOKIE } from "@/lib/season";
import { NEW_YEAR_UNTIL } from "@/lib/new-year";

/** Allume ou éteint l'habillage de saison, dans ce navigateur. */
export async function setSeasonActive(active: boolean): Promise<void> {
  const store = await cookies();
  if (active === true) {
    store.delete(SEASON_COOKIE);
  } else {
    // Inutile une fois la saison passée : le choix ne vaut pas pour la suivante.
    store.set(SEASON_COOKIE, "off", {
      expires: new Date(NEW_YEAR_UNTIL),
      sameSite: "lax",
    });
  }
}
