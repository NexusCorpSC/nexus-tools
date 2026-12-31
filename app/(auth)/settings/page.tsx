import type { Metadata } from "next";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { ObjectId } from "mongodb";
import { isHiddenFromLeaderboard } from "@/lib/gamification";
import { AddPasskeyForm, LeaderboardVisibilityToggle } from "./components";
import { AccountDataSection } from "./account-data";
import { ConnectedApps } from "./connected-apps";

export const metadata: Metadata = {
  title: "Paramètres",
  description: "Gérez vos paramètres de sécurité : passkeys, WebAuthN et préférences de connexion.",
  robots: { index: false, follow: false },
};

export default async function ProfilePage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    return <>Not authenticated.</>;
  }

  const [passKeys, hidden] = await Promise.all([
    auth.api.listPasskeys({ headers: await headers() }),
    isHiddenFromLeaderboard(new ObjectId(session.user.id)),
  ]);

  return (
    <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <h1 className="text-2xl font-bold mb-4">Paramètres</h1>

      <h2 className="text-xl font-semibold">Passkeys/WebAuthN</h2>
      
      {passKeys.length === 0 ? (
        <p>Aucun passkey enregistré.</p>
      ) : (
        <ul className="list-disc list-inside">
          {passKeys.map((pk) => (
            <li key={pk.id} className="flex items-center justify-between">
              <span>{pk.name}</span>
              <span className="text-sm text-nexus-accent/75">
                Enregistré le{" "}
                {new Date(pk.createdAt).toLocaleDateString("fr-FR", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "2-digit",
                })}
              </span>
            </li>
          ))}
        </ul>
      )}

      <AddPasskeyForm />

      <h2 id="classement" className="scroll-mt-20 pt-4 text-xl font-semibold">
        Classement
      </h2>
      <LeaderboardVisibilityToggle initialHidden={hidden} />

      <ConnectedApps />

      <AccountDataSection email={session.user.email} />
    </div>
  );
}
