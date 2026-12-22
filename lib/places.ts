import "server-only";
/** Les lieux du jeu : lecture, écriture, plans et import (un fichier par rôle dans `lib/places/`). */
export { PUBLIC_PLACES } from "@/lib/places/store";
export {
  type PlaceInput,
  normalizePlacePosition,
  normalizePlaceInput,
  normalizePlacePlan,
} from "@/lib/places/input";
export { recomputeSubtree, recomputeAllPlaces } from "@/lib/places/tree";
export {
  type PlaceFilters,
  filterPlaces,
  listPlaceTree,
  getPlaceBySlug,
  getPlaceDetails,
  getPlacePlan,
  getPlacePlans,
  getNpsBodies,
  getNpsData,
  getPlaceFacets,
  getPlacesBySlugs,
} from "@/lib/places/read";
export {
  listPlaceGroups,
  type LendablePlace,
  listLendablePlans,
  type SharePlanReport,
  sharePlanToPlaces,
  removeBorrowedPlan,
} from "@/lib/places/plan-sharing";
export {
  PlaceParentError,
  assertParentIsSound,
  createPlace,
  confirmPlaceServices,
  updatePlace,
  deletePlace,
  setPlaceImage,
  setPlacesImage,
  setPlaceImageIfMissing,
  clearPlaceImageIf,
  savePlacePlans,
  PlansChangedError,
  findPlaceBySource,
  type ImportPlaceOutcome,
  upsertImportedPlace,
} from "@/lib/places/write";
