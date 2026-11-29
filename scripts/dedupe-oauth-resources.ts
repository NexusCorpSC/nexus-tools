/**
 * Retire les doublons de la collection `oauthResources`.
 *
 *   npm run dedupe:oauth-resources            (liste seulement)
 *   npm run dedupe:oauth-resources -- --apply (supprime)
 *
 * better-auth inscrit la ressource `/mcp` au premier accès. Plusieurs
 * instances démarrées en même temps l'ont inscrite chacune de leur côté : la
 * collection tient plusieurs lignes pour le même `identifier`, et l'index
 * unique que better-auth veut poser dessus échoue à chaque démarrage
 * (« DuplicateKey 11000 »), sans jamais garantir l'unicité.
 *
 * Les autres collections désignent une ressource par son `identifier`, pas
 * par son `_id` : garder la plus ancienne ligne de chaque groupe et retirer
 * les autres ne casse aucun lien. Une fois les doublons partis, l'index se
 * pose de lui-même au démarrage suivant.
 */

import db from "@/lib/db";

async function main() {
  const apply = process.argv.includes("--apply");
  const resources = db.db().collection("oauthResources");

  const groups = await resources
    .aggregate<{ _id: unknown; ids: unknown[] }>([
      { $sort: { _id: 1 } },
      { $group: { _id: "$identifier", ids: { $push: "$_id" } } },
      { $match: { "ids.1": { $exists: true } } },
    ])
    .toArray();

  if (groups.length === 0) {
    console.log("Aucun doublon dans oauthResources.");
    return;
  }

  let removed = 0;
  for (const group of groups) {
    const [kept, ...extra] = group.ids;
    console.log(
      `${String(group._id)} : ${group.ids.length} lignes, on garde ${String(kept)}`,
    );
    if (apply) {
      const result = await resources.deleteMany({
        _id: { $in: extra },
      } as Parameters<typeof resources.deleteMany>[0]);
      removed += result.deletedCount;
    } else {
      removed += extra.length;
    }
  }
  console.log(
    apply
      ? `${removed} doublon(s) supprimé(s).`
      : `${removed} doublon(s) à supprimer : relancer avec --apply.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.close());
