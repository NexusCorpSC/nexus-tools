import "server-only";

import { getTranslations } from "next-intl/server";
import { responseDelayParts, type ShopTrust } from "@/lib/shop-trust";

/**
 * Les chiffres de confiance mis en mots : en tuiles (fiche, magasin) ou sur
 * une ligne (cartes de magasin). Un chiffre trop peu fondé reste muet.
 */
export async function trustTexts() {
  const t = await getTranslations("Shopping.trust");
  const delay = (minutes: number) => t("delay", responseDelayParts(minutes));

  return {
    /** Les tuiles « valeur + légende », dans l'ordre des maquettes. */
    figures(trust: ShopTrust) {
      return [
        { value: String(trust.delivered), label: t("deliveredLabel") },
        {
          value:
            trust.responseMinutes === undefined
              ? "—"
              : delay(trust.responseMinutes),
          label: t("responseLabel"),
        },
        {
          value:
            trust.handoverRate === undefined
              ? "—"
              : `${Math.round(trust.handoverRate * 100)} %`,
          label: t("rateLabel"),
        },
      ];
    },
    /** Une ligne courte pour une carte : « 31 remises · répond en ~2 h ». */
    summary(trust: ShopTrust) {
      const parts = [t("delivered", { count: trust.delivered })];
      if (trust.responseMinutes !== undefined) {
        parts.push(t("respondsIn", { delay: delay(trust.responseMinutes) }));
      }
      return parts.join(" · ");
    },
  };
}
