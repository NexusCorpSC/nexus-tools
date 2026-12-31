/**
 * Some calculations live in both nexus-tools (lib/) and nexus-app (src/lib/):
 * the same trip or the same recipe has to give the same result on both sides.
 *
 *   node scripts/shared.mjs check    fails when a shared file no longer
 *                                    matches the fingerprint in shared.json
 *   node scripts/shared.mjs update   writes the fingerprints again
 *
 * After changing one of them: make the same change in the other repository,
 * run `update` in both, and check that both shared.json are identical.
 * Comments and imports are left out, since they differ from one side to the
 * other. This script is itself the same in both repositories.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILES = [
  "aaron-halo",
  "blueprint-quality",
  "item-tooltip",
  "new-year",
  "planet-map-geometry",
  "quantum-route",
];

const path = (relative) =>
  fileURLToPath(new URL(`../${relative}`, import.meta.url));
const folder = existsSync(path("src/lib")) ? "src/lib" : "lib";
const manifest = path("shared.json");

function fingerprint(name) {
  const code = readFileSync(path(`${folder}/${name}.ts`), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/^import [\s\S]*?;$/gm, "")
    .replace(/^\s*\/\*[\s\S]*?\*\/$/gm, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return createHash("sha256").update(code).digest("hex");
}

const current = Object.fromEntries(
  FILES.map((name) => [name, fingerprint(name)]),
);

if (process.argv[2] === "update") {
  writeFileSync(manifest, `${JSON.stringify(current, null, 2)}\n`);
} else if (process.argv[2] === "check") {
  const known = JSON.parse(readFileSync(manifest, "utf8"));
  const changed = FILES.filter((name) => current[name] !== known[name]);
  if (changed.length > 0) {
    console.error(
      `${changed.join(", ")} (${folder}) changed: this code is shared with the other Nexus repository.\n` +
        "Make the same change there, then run `node scripts/shared.mjs update` in both.",
    );
    process.exit(1);
  }
  console.log(`${FILES.length} shared files match shared.json`);
} else {
  console.error("usage: node scripts/shared.mjs check|update");
  process.exit(2);
}
