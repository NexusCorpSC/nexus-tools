import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { confirmDesktopConnectAction } from "./actions";
import { parseDesktopConnectParams } from "./params";

export const metadata: Metadata = {
  title: "Connexion de Nexus App",
  description: "Connectez l'application Nexus App à votre compte Nexus Tools.",
  robots: { index: false, follow: false },
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm rounded-2xl border border-nexus-accent/20 bg-nexus-panel/70 p-8 text-center shadow-xl shadow-black/20 backdrop-blur-sm">
        {children}
      </div>
    </div>
  );
}

/**
 * Point d'entrée de la connexion de Nexus App (voir `lib/desktop-auth.ts`).
 *
 * Connecté, l'utilisateur confirme qu'il veut ouvrir son compte à
 * l'application, puis il est renvoyé vers elle ; sinon, il passe d'abord par
 * la page de connexion, qui le ramène ici. Le code n'est émis qu'au clic :
 * un programme local qui ouvrirait cette page en douce n'obtient rien.
 *
 * La redirection ne va jamais qu'à la boucle locale : un lien vers cette page
 * ne peut envoyer le code nulle part ailleurs que sur la machine de celui qui
 * clique.
 */
export default async function DesktopConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ [_: string]: string | string[] | undefined }>;
}) {
  const t = await getTranslations("DesktopConnect");
  const query = await searchParams;
  const params = parseDesktopConnectParams({
    port: first(query.port),
    state: first(query.state),
    challenge: first(query.challenge),
  });

  if (!params) {
    return (
      <Card>
        <h1 className="mb-4 text-2xl font-bold text-nexus-bright">
          {t("invalidTitle")}
        </h1>
        <p className="text-sm text-nexus-accent/80">{t("invalidBody")}</p>
      </Card>
    );
  }

  const session = await auth.api.getSession({ headers: await headers() });

  if (!session?.user) {
    const back = `/desktop/connect?${new URLSearchParams({
      port: String(params.port),
      state: params.state,
      challenge: params.challenge,
    })}`;
    redirect(`/login?callbackUrl=${encodeURIComponent(back)}`);
  }

  return (
    <Card>
      <h1 className="mb-4 text-2xl font-bold text-nexus-bright">{t("title")}</h1>
      <p className="mb-2 text-sm text-nexus-accent/80">
        {t("body", { name: session.user.name || session.user.email })}
      </p>
      <p className="mb-6 text-xs text-nexus-accent/75">{t("warning")}</p>
      <form action={confirmDesktopConnectAction}>
        <input type="hidden" name="port" value={params.port} />
        <input type="hidden" name="state" value={params.state} />
        <input type="hidden" name="challenge" value={params.challenge} />
        <button
          type="submit"
          className="h-10 w-full rounded-md bg-nexus-tint-48 px-4 text-sm font-medium text-white hover:bg-nexus-tint-52/85"
        >
          {t("confirm")}
        </button>
      </form>
    </Card>
  );
}
