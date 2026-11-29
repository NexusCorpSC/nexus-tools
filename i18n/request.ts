import { getRequestConfig } from "next-intl/server";
import { defaultLocale, locales } from "@/i18n/config";
import { getUserLocale } from "@/i18n/locale";

export default getRequestConfig(async () => {
  // Provide a static locale, fetch a user setting,
  // read from `cookies()`, `headers()`, etc.
  // Le cookie vient du navigateur : une valeur inconnue ne doit pas faire
  // chercher un catalogue qui n'existe pas (erreur 500).
  const wanted = await getUserLocale();
  const locale = (locales as readonly string[]).includes(wanted)
    ? wanted
    : defaultLocale;

  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
  };
});
