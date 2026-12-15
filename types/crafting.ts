export type BlueprintStatistics = {
  [statName: string]: { value: string | number; unit?: string };
};

export type BlueprintRecipeComponentOption = {
  quantity: number;
  minQuality?: number;
  /** `SCU` pour une ressource, `unit` pour un objet (imports). */
  unit?: string;
  name: string;
};

/**
 * Un tronçon de la courbe qualité → effet : de `from` à `to` (qualité du
 * matériau, 0 à 1000), l'effet va linéairement de `start` à `end`.
 */
export type QualityModifierSegment = {
  from: number;
  to: number;
  start: number;
  end: number;
};

/**
 * L'effet de la qualité du matériau d'un emplacement sur une propriété de
 * l'objet fabriqué (données du jeu, import:game-data). `multiplier` multiplie
 * la valeur de base (×1,2 à ×0,8) ; `additive` lui ajoute un entier (+1 point
 * d'énergie).
 */
export type BlueprintQualityModifier = {
  /** Clé de la propriété en jeu : `weapon_firerate`, `health_maxhealth`… */
  key: string;
  /** Libellé du jeu (anglais), repli quand la clé n'a pas de traduction. */
  label: string;
  /** Sens dans lequel la propriété est meilleure. */
  betterWhen?: "higher" | "lower" | "neutral";
  mode: "multiplier" | "additive";
  segments: QualityModifierSegment[];
};

export type BlueprintRecipeComponent = {
  name: string;
  options: BlueprintRecipeComponentOption[];
  /** Effets de la qualité du matériau de cet emplacement (imports). */
  modifiers?: BlueprintQualityModifier[];
};

/**
 * Une statistique de base de l'objet fabriqué que la qualité modifie
 * (lue sur la fiche de l'objet du wiki à l'import).
 */
export type BlueprintCraftedStat = {
  /** Identifiant traduit sur le site et dans l'app : `fireRate`, `dps`… */
  id: string;
  /** Mode de tir pour les armes (« Rapid », « Single »), sinon absent. */
  group?: string;
  value: number;
  unit?: string;
  /** Les propriétés (`BlueprintQualityModifier.key`) qui la modifient. */
  keys: string[];
};

export type BlueprintRecipe = {
  craftingTime: number;
  components: BlueprintRecipeComponent[];
  /** Statistiques de base de l'objet fabriqué touchées par la qualité. */
  craftedStats?: BlueprintCraftedStat[];
};

export type Blueprint = {
  /**
   * nanoid
   */
  id: string;
  name: string;
  slug: string;
  description: string;
  category: string;
  subcategory?: string;
  imageUrl?: string;
  owned?: boolean;
  /** Tier du blueprint (défaut : 0) */
  tier?: number;
  /** Temps de fabrication en secondes */
  craftingTime?: number;
  /** Statistiques de l'objet fabriqué */
  statistics?: BlueprintStatistics;
  /** Recette de fabrication */
  recipe?: BlueprintRecipe;
  /** Où obtenir ce blueprint */
  obtention?: string;
  /** Quand un joueur a confirmé `obtention` pour la dernière fois. */
  obtentionConfirmedAt?: string;
  isDefault?: boolean;
  // Les champs suivants ne sont posés que par l'import des données du jeu
  // (`npm run import:game-data`), sur les blueprints qui en viennent.
  /** GUID du blueprint dans le jeu : la clé qu'un ré-import retrouve. */
  gameId?: string;
  /** Le nom en jeu, que l'administrateur peut avoir remplacé dans `name`. */
  gameName?: string;
  gameTag?: string;
  /** GUID de l'objet fabriqué (le `source.id` des objets importés du wiki). */
  productEntityClass?: string;
  /** Les slugs qu'un renommage en jeu a remplacés, qui redirigent ici. */
  previousSlugs?: string[];
  /** Version du jeu dont le blueprint a disparu. */
  removedInVersion?: string;
};

export type UserBlueprint = {
  blueprintId: Blueprint["id"];
  userId: string;
  addedAt: string;
};
