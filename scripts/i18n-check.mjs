/**
 * Vérifie que les trois langues du site disent la même chose.
 *
 *   npm run i18n:check
 *
 * Échoue si une langue n'a pas une clé que le français a, en a une de trop,
 * n'attend pas les mêmes variables, ou contient un message ICU invalide.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";

const DIR = join(import.meta.dirname, "..", "messages");
const REFERENCE = "fr";

function flatten(tree, prefix = "", out = new Map()) {
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") flatten(value, path, out);
    else out.set(path, value);
  }
  return out;
}

/**
 * Les variables d'un message. Celles qui n'y servent qu'à accorder (`plural`,
 * `select`) sont `false` : une autre langue peut n'avoir rien à accorder.
 */
function variables(nodes, out = new Map()) {
  for (const node of nodes) {
    if (node.type === TYPE.literal || node.type === TYPE.pound) continue;
    // Les balises comptent aussi : le code les remplit comme une variable.
    const agrees = node.type === TYPE.plural || node.type === TYPE.select;
    out.set(node.value, out.get(node.value) || !agrees);
    if (node.children) variables(node.children, out);
    for (const option of Object.values(node.options ?? {})) {
      variables(option.value, out);
    }
  }
  return out;
}

const problems = [];
const locales = readdirSync(DIR)
  .filter((file) => file.endsWith(".json"))
  .map((file) => file.slice(0, -5));
const catalogues = new Map(
  locales.map((locale) => {
    const messages = flatten(
      JSON.parse(readFileSync(join(DIR, `${locale}.json`), "utf8")),
    );
    const parsed = new Map();
    for (const [key, value] of messages) {
      try {
        parsed.set(key, variables(parse(value)));
      } catch (error) {
        problems.push(`${locale} : ${key} n'est pas un message ICU valide (${error.message})`);
        parsed.set(key, null);
      }
    }
    return [locale, parsed];
  }),
);

const reference = catalogues.get(REFERENCE);
for (const [locale, messages] of catalogues) {
  if (locale === REFERENCE) continue;
  for (const [key, expected] of reference) {
    if (!messages.has(key)) {
      problems.push(`${locale} : il manque ${key}`);
      continue;
    }
    const own = messages.get(key);
    if (!own || !expected) continue;
    const gap = [
      ...[...expected].filter(([name, shown]) => shown && !own.has(name)),
      ...[...own].filter(([name]) => !expected.has(name)),
    ].map(([name]) => name);
    if (gap.length > 0) {
      problems.push(`${locale} : ${key} n'a pas les mêmes variables (${gap.join(", ")})`);
    }
  }
  for (const key of messages.keys()) {
    if (!reference.has(key)) problems.push(`${locale} : ${key} n'existe pas en français`);
  }
}

if (problems.length > 0) {
  console.error(`${problems.join("\n")}\n\n${problems.length} problème(s)`);
  process.exit(1);
}
console.log(`${reference.size} messages identiques en ${locales.join(", ")}`);
