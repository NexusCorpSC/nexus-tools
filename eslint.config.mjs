import { defineConfig } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  {
    // Le décodeur Draco est un binaire recopié depuis three à l'installation :
    // du code généré, que personne ne relit et que rien ne corrigera.
    ignores: ["public/draco/**"],
  },
  {
    extends: [...nextCoreWebVitals, ...nextTypescript],
  },
  {
    // Un `setState` dans un effet coûte un rendu de plus, sans rien casser :
    // vingt-cinq composants chargent encore leurs données ou se recalent
    // ainsi. À reprendre un par un, en passant dessus ; en avertissement pour
    // que le reste du contrôle puisse bloquer une PR.
    rules: { "react-hooks/set-state-in-effect": "warn" },
  },
  {
    // Les vues MCP Apps ne sont pas des pages Next : pas de `next/image`.
    files: ["mcp-views/**"],
    rules: { "@next/next/no-img-element": "off" },
  },
]);