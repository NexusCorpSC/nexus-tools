import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy } from "@/lib/content-security-policy";

/**
 * Pose la politique de sécurité du contenu des pages, avec un jeton tiré à
 * chaque affichage. Next lit le jeton dans l'en-tête de la requête et le met
 * sur ses propres scripts ; un script injecté dans la page ne l'a pas, et le
 * navigateur refuse de l'exécuter.
 *
 * Il faut pour cela que la page soit rendue à la demande, ce qui est le cas de
 * tout le site : la mise en page racine lit la langue dans un cookie.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce);

  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      // Les pages seulement : ni les API, ni `/mcp` et les adresses de
      // découverte OAuth, ni les fichiers.
      source:
        "/((?!api/|mcp|discord|_next/|_vercel/|\\.well-known/|draco/|fonts/|.*\\.(?:ico|png|jpg|svg|js|txt|xml|webmanifest)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
