import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";
import manifest from "./client-namespaces.json";

const sections: Record<string, string[] | undefined> = manifest.sections;

/**
 * Passe aux composants client les seules traductions dont ils ont besoin,
 * plutôt que le catalogue entier (plus de 200 Ko par page).
 *
 * Sans `section`, ce sont celles de la mise en page racine. Avec, celles du
 * dossier de `app/` nommé, qui remplacent les premières pour tout ce qu'il
 * affiche. La liste vient de `i18n/client-namespaces.json`, que
 * `npm run i18n:client` calcule en suivant les imports et que le build
 * régénère.
 *
 * En développement, tout le catalogue passe : un texte ajouté s'affiche sans
 * avoir à relancer le script.
 */
export async function ClientMessages({
  section,
  children,
}: {
  section?: string;
  children: ReactNode;
}) {
  const all = await getMessages();
  if (process.env.NODE_ENV === "development") {
    return section ? (
      children
    ) : (
      <NextIntlClientProvider messages={all}>{children}</NextIntlClientProvider>
    );
  }

  const names = section ? sections[section] : manifest.shell;
  // Une section inconnue du fichier garde ce que la racine fournit déjà.
  if (!names) return children;
  const messages = Object.fromEntries(
    names.filter((name) => name in all).map((name) => [name, all[name]]),
  );
  return (
    <NextIntlClientProvider messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
