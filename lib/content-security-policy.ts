/** Ce qui vaut pour toute réponse, page ou non (`next.config.ts`). */
export const BASE_POLICY =
  "frame-ancestors 'none'; base-uri 'self'; object-src 'none'";

/**
 * La politique d'une page : d'où peut venir un script.
 *
 * - `'self'` et le jeton : les fichiers du site et les scripts que Next écrit
 *   dans la page ;
 * - `'wasm-unsafe-eval'` : le décodeur Draco des vaisseaux en 3D, du
 *   WebAssembly (`eval` reste interdit) ;
 * - `blob:` pour les workers seulement : three.js crée le sien ainsi.
 *
 * Images, styles et connexions ne sont pas limités : les fiches montrent des
 * images de nombreux sites, et React pose des styles en ligne.
 */
export function contentSecurityPolicy(nonce: string): string {
  const scripts = ["'self'", `'nonce-${nonce}'`, "'wasm-unsafe-eval'"];
  // React s'en sert en développement pour recomposer les piles d'erreurs.
  if (process.env.NODE_ENV === "development") scripts.push("'unsafe-eval'");
  // La barre de commentaires de Vercel, sur les déploiements d'essai.
  if (process.env.VERCEL_ENV === "preview") scripts.push("https://vercel.live");

  return [
    BASE_POLICY,
    `script-src ${scripts.join(" ")}`,
    "worker-src 'self' blob:",
  ].join("; ");
}
