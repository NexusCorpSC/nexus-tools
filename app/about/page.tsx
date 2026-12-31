import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "À propos",
  description:
    "Découvrez Nexus Tools, une collection d'outils pour Star Citizen maintenue par la Nexus Corporation. Informations sur la confidentialité de vos données.",
  openGraph: {
    title: "À propos — Nexus Tools",
    description:
      "Nexus Tools est maintenu par la Nexus Corporation, organisation francophone Star Citizen.",
    url: "https://tools.services.nexus/about",
  },
};

export default function Page() {
  return (
    <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <h1 className="text-2xl font-bold mb-4">A propos de Nexus Tools</h1>

      <p>
        Nexus Tools est une collection d&apos;outils pour Star Citizen. Ils sont
        maintenus principalement par les membres de la Nexus Corporation,
        organisation francophone Star Citizen.
      </p>

      <h2 className="text-xl font-bold mb-4">Données personnelles</h2>

      <p>
        Votre email est conservé afin de permettre votre connexion. Aucun
        courriel promotionnel ne vous sera envoyé et cette information
        n&apos;est pas partagée avec des tiers ni même les autres joueurs (sauf
        si vous choisissez de le faire avec certaines personnes précises).
      </p>
    </div>
  );
}
