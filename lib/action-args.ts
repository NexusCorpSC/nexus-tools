/**
 * Les arguments d'une action serveur arrivent tels que le navigateur les
 * envoie : le type TypeScript n'existe plus à l'exécution, et un appel forgé
 * peut passer un objet là où l'on attend un identifiant. Glissé dans un filtre
 * MongoDB, cet objet devient un opérateur (`{ $ne: null }`, `{ $in: [...] }`)
 * et contourne la vérification d'accès. Chaque action contrôle donc ses
 * arguments avant de s'en servir.
 */
export class ActionArgumentError extends Error {
  constructor() {
    super("INVALID_ARGUMENT");
    this.name = "ActionArgumentError";
  }
}

const DEFAULT_MAX = 500;

/** Refuse tout ce qui n'est pas un texte de longueur raisonnable. */
export function assertText(
  value: unknown,
  max: number = DEFAULT_MAX,
): asserts value is string {
  if (typeof value !== "string" || value.length > max) {
    throw new ActionArgumentError();
  }
}

/** Plusieurs identifiants d'un coup, en tête d'une action. */
export function assertTexts(...values: unknown[]): void {
  for (const value of values) assertText(value);
}

/** Un texte facultatif : absent, ou un vrai texte. */
export function assertOptionalText(
  value: unknown,
  max: number = DEFAULT_MAX,
): asserts value is string | undefined {
  if (value !== undefined && value !== null) assertText(value, max);
}

/** Une liste de textes, bornée pour ne pas servir à saturer la base. */
export function assertTextList(
  value: unknown,
  maxItems = 500,
): asserts value is string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new ActionArgumentError();
  }
  for (const entry of value) assertText(entry);
}

/** Un nombre fini ; `NaN`, l'infini et les objets sont refusés. */
export function assertNumber(value: unknown): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ActionArgumentError();
  }
}

/** Un objet simple (ni tableau ni `null`), dont on lira les champs un à un. */
export function assertRecord(
  value: unknown,
): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ActionArgumentError();
  }
}
