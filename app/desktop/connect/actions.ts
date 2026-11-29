"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { issueDesktopCode } from "@/lib/desktop-auth";
import { parseDesktopConnectParams } from "./params";

/**
 * L'utilisateur a confirmé : le code part vers l'application, sur la boucle
 * locale. Rien n'est émis avant ce clic, pour qu'un programme qui ouvrirait
 * la page de connexion à l'insu de l'utilisateur n'obtienne pas de session.
 */
export async function confirmDesktopConnectAction(formData: FormData) {
  const params = parseDesktopConnectParams({
    port: formData.get("port"),
    state: formData.get("state"),
    challenge: formData.get("challenge"),
  });
  if (!params) throw new Error("INVALID_REQUEST");

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) throw new Error("NOT_AUTHENTICATED");

  const code = await issueDesktopCode(
    await auth.$context,
    session.user.id,
    params.challenge,
  );

  redirect(
    `http://127.0.0.1:${params.port}/callback?${new URLSearchParams({ code, state: params.state })}`,
  );
}
