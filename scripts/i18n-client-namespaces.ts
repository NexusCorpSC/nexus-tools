/**
 * Calcule quelles traductions chaque partie du site envoie au navigateur.
 *
 *   npm run i18n:client            (réécrit i18n/client-namespaces.json)
 *   npm run i18n:client -- --check (échoue si le fichier n'est plus à jour)
 *
 * Les composants client lisent leurs textes dans le catalogue que le serveur
 * leur passe (`NextIntlClientProvider`). Passé en entier, il pèse plus de
 * 200 Ko dans chaque page, pour quelques dizaines de textes utilisés. Ici, on
 * suit les imports depuis chaque dossier de premier niveau de `app/` et on
 * relève les espaces de noms demandés par `useTranslations("…")` :
 *
 * - `shell` : ce que la mise en page racine affiche partout (barre du haut,
 *   pied de page, panneaux), plus la page d'accueil ;
 * - `sections` : ce dont chaque dossier a besoin en plus, servi par son
 *   `layout.tsx` (`<ClientMessages section="…">`, voir
 *   `i18n/client-messages.tsx`).
 *
 * Un dossier sans ce `layout.tsx` n'est pas oublié : ses espaces de noms
 * rejoignent `shell`, et il fonctionne, en plus lourd. Le build relance ce
 * script : le fichier servi en production est toujours juste.
 */

import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, normalize } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const OUTPUT = join(ROOT, "i18n", "client-namespaces.json");
/** Des dossiers de `app/` qui ne rendent aucune page. */
const NOT_SECTIONS = new Set(["api", "fonts", "mcp", ".well-known"]);
/** Rendus à l'intérieur de n'importe quelle section quand une page échoue. */
const ROOT_FALLBACKS = [
  "not-found.tsx",
  "error.tsx",
  "forbidden.tsx",
  "unauthorized.tsx",
];

const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;
const USE_TRANSLATIONS = /useTranslations\(\s*([^)]*?)\s*\)/g;

function resolve(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = join(ROOT, specifier.slice(2));
  else if (specifier.startsWith("."))
    base = normalize(join(dirname(from), specifier));
  else return null;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

type FileInfo = { namespaces: string[]; imports: string[] };
const files = new Map<string, FileInfo>();

function read(path: string): FileInfo {
  const known = files.get(path);
  if (known) return known;
  const info: FileInfo = { namespaces: [], imports: [] };
  files.set(path, info);
  if (!/\.tsx?$/.test(path)) return info;
  const source = readFileSync(path, "utf8");
  for (const match of source.matchAll(USE_TRANSLATIONS)) {
    const literal = /^["'`]([\w.-]+)["'`]$/.exec(match[1]);
    if (!literal) {
      // Sans nom fixe, impossible de savoir quoi envoyer : tout casserait en
      // silence. Mieux vaut l'apprendre ici.
      throw new Error(
        `${path} : useTranslations(${match[1]}) doit recevoir un nom d'espace littéral.`,
      );
    }
    info.namespaces.push(literal[1].split(".")[0]);
  }
  for (const match of source.matchAll(IMPORT)) {
    const target = resolve(path, match[1]);
    if (target) info.imports.push(target);
  }
  return info;
}

function closure(entries: string[]): Set<string> {
  const seen = new Set<string>();
  const namespaces = new Set<string>();
  const stack = [...entries];
  while (stack.length > 0) {
    const path = stack.pop()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const info = read(path);
    for (const name of info.namespaces) namespaces.add(name);
    stack.push(...info.imports);
  }
  return namespaces;
}

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return walk(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function build() {
  const app = join(ROOT, "app");
  const fallbacks = closure(
    ROOT_FALLBACKS.map((name) => join(app, name)).filter(existsSync),
  );
  const shell = closure(
    readdirSync(app)
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => join(app, name)),
  );
  const sections: Record<string, string[]> = {};

  for (const entry of readdirSync(app, { withFileTypes: true })) {
    if (!entry.isDirectory() || NOT_SECTIONS.has(entry.name)) continue;
    const directory = join(app, entry.name);
    const namespaces = closure(walk(directory));
    if (namespaces.size === 0) continue;
    const layout = join(directory, "layout.tsx");
    const wired =
      existsSync(layout) &&
      readFileSync(layout, "utf8").includes(
        `<ClientMessages section="${entry.name}"`,
      );
    if (!wired) {
      for (const name of namespaces) shell.add(name);
      continue;
    }
    for (const name of fallbacks) namespaces.add(name);
    sections[entry.name] = [...namespaces].sort();
  }

  return { shell: [...shell].sort(), sections };
}

const content = `${JSON.stringify(build(), null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (!existsSync(OUTPUT) || readFileSync(OUTPUT, "utf8") !== content) {
    console.error(
      "i18n/client-namespaces.json n'est plus à jour : lancer `npm run i18n:client`.",
    );
    process.exit(1);
  }
} else {
  writeFileSync(OUTPUT, content);
}
