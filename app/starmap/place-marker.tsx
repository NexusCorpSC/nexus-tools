import {
  MARKER_COLOR,
  PRIVATE_MARKER_COLOR,
  SYSTEM_LOOK,
  isStarMapSystem,
  markerShape,
  type StarMapPlace,
} from "@/lib/star-map-layout";

/** Le repère d'un lieu dans les listes, le même que sur la carte. */
export function PlaceMarker({ place }: { place: StarMapPlace }) {
  const color = place.marker
    ? place.marker.color
    : place.private
      ? PRIVATE_MARKER_COLOR
      : isStarMapSystem(place.slug)
        ? SYSTEM_LOOK[place.slug].color
        : (MARKER_COLOR[place.type] ?? MARKER_COLOR.planet);
  const shape = place.marker
    ? "pin"
    : place.private
      ? "private"
      : markerShape(place.type);
  return (
    <i
      aria-hidden
      className={`star-map-marker ${shape}`}
      style={{ "--c": color } as React.CSSProperties}
    />
  );
}
