import { isPkceValue } from "@/lib/desktop-auth";

/** Ce que l'application renvoie tel quel pour reconnaître sa demande. */
const STATE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export type DesktopConnectParams = {
  port: number;
  state: string;
  challenge: string;
};

function parsePort(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,5}$/.test(value)) return null;
  const port = Number(value);
  return port >= 1024 && port <= 65535 ? port : null;
}

/**
 * Les trois paramètres d'une demande de connexion de Nexus App, ou rien si
 * l'un d'eux n'a pas la forme attendue. La page et l'action de confirmation
 * passent toutes deux par ici : l'action ne fait pas confiance au formulaire.
 */
export function parseDesktopConnectParams(input: {
  port: unknown;
  state: unknown;
  challenge: unknown;
}): DesktopConnectParams | null {
  const port = parsePort(input.port);
  const { state, challenge } = input;
  if (
    !port ||
    typeof state !== "string" ||
    !STATE_PATTERN.test(state) ||
    !isPkceValue(challenge)
  ) {
    return null;
  }
  return { port, state, challenge };
}
