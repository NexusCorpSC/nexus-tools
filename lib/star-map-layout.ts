/**
 * La géométrie de la Star Map (`/starmap`) : où chaque lieu se dessine dans la
 * scène 3D, à partir des positions en mètres du catalogue.
 *
 * À l'échelle, Stanton tiendrait dans un écran et ses lunes seraient des
 * pixels perdus à côté de leur planète. On compresse donc, chaque niveau à sa
 * façon, en gardant les directions : les distances au soleil en racine carrée,
 * celles d'une lune à sa planète aussi, l'altitude d'une station en
 * logarithme. Les rapports se perdent, l'ordre et les angles restent.
 *
 * Repère du jeu : X et Y dans le plan des orbites, Z vers le nord. Repère de la
 * scène (Three.js) : Y vers le haut. On passe de l'un à l'autre par
 * (x, y, z) → (x, z, −y).
 *
 * Pur et sans Three.js : se teste et se relit sans navigateur.
 */

import {
  geoOfPoint,
  groundDistance,
  headingTo,
  type LatLon,
} from "@/lib/planet-map-geometry";
import type { MarkerKind } from "@/types/markers";
import type { PlaceType } from "@/types/places";

/** Les systèmes que la carte montre, par leur slug au catalogue. */
export const STAR_MAP_SYSTEMS = ["stanton", "pyro", "nyx"] as const;

export type StarMapSystem = (typeof STAR_MAP_SYSTEMS)[number];

/** Où chaque système se tient dans la scène, et sa couleur. */
export const SYSTEM_LOOK: Record<
  StarMapSystem,
  { center: Vec3; color: string; sky: [string, string, string] }
> = {
  stanton: {
    center: [-250, 0, 140],
    color: "#7fc4ff",
    sky: ["#1d4fa0", "#0f7d93", "#3a2f8a"],
  },
  pyro: {
    center: [270, 0, 90],
    color: "#ff8a3d",
    sky: ["#8a2f12", "#b0571c", "#5a1240"],
  },
  nyx: {
    center: [10, -20, -300],
    color: "#b59bff",
    sky: ["#3b2a8f", "#1f7a6a", "#7a2a8a"],
  },
};

/** La couleur d'un repère, par type de lieu. */
export const MARKER_COLOR: Record<string, string> = {
  star: "#c9e4ff",
  planet: "#c9e4ff",
  moon: "#a9c0d4",
  station: "#9ed0ff",
  city: "#7ff0d0",
  spaceport: "#7ff0d0",
  outpost: "#a4b8c8",
  district: "#7ff0d0",
  building: "#a4b8c8",
  shop: "#ffc76a",
};

/** La couleur d'un lieu privé, quel que soit son type : la teinte des lieux privés du site. */
export const PRIVATE_MARKER_COLOR = "#c4b2ff";

/** La forme du repère dans les étiquettes et les listes. */
export function markerShape(type: string): string {
  if (type === "station") return "station";
  if (type === "city" || type === "spaceport") return "city";
  if (
    type === "outpost" ||
    type === "building" ||
    type === "shop" ||
    type === "district"
  )
    return "outpost";
  return "";
}

/** Les couloirs de saut tracés entre les systèmes. */
export const STAR_MAP_LANES: [StarMapSystem, StarMapSystem][] = [
  ["stanton", "pyro"],
  ["pyro", "nyx"],
  ["stanton", "nyx"],
];

export type Vec3 = [number, number, number];

/** Un lieu tel que le serveur l'envoie à la carte. */
export type StarMapPlace = {
  slug: string;
  name: string;
  type: PlaceType;
  parentSlug?: string;
  /**
   * Où il se trouve, en mètres : sa position (relevée en jeu ou importée de
   * starmap.space), sinon le centre d'un corps pour le NPS.
   */
  at?: { body?: string; x: number; y: number; z: number };
  /** Le rayon d'un corps, en mètres. */
  radius?: number;
  /**
   * Un lieu privé, que seuls son créateur et son organisation voient. `org` :
   * l'organisation qui le voit aussi.
   */
  private?: { org?: string };
  /**
   * Un marqueur du joueur (`lib/markers.ts`) : il se place comme un lieu, sous
   * son corps ou son système, avec le type `outpost`, mais se dessine en
   * épingle de la couleur de sa collection.
   */
  marker?: StarMapMarker;
};

/** Ce que la carte de surface d'un corps apporte à la Star Map. */
export type StarMapSurface = {
  /** L'image à poser sur la sphère, longitude −180° à gauche. */
  texture: string;
  /** Le rayon du sol, en mètres. */
  radius: number;
};

/** Ce que la carte montre d'un marqueur. */
export type StarMapMarker = {
  id: string;
  color: string;
  kind: MarkerKind;
  note?: string;
  /** L'id de sa collection, ou `none`, pour masquer une collection d'un coup. */
  collectionKey: string;
  collection?: string;
  /** L'organisation qui le voit aussi. */
  org?: string;
  /** Son créateur, quand ce n'est pas celui qui regarde. */
  owner?: string;
  createdAt: string;
};

/** Un joueur en jeu, tel que la scène le dessine. */
export type StarMapPlayer = {
  id: string;
  name: string;
  /** Ce que lit un lecteur d'écran. */
  label: string;
  avatar: string | null;
  /** Moi, un ami, ou un membre d'une de mes organisations. */
  kind: "me" | "friend" | "org";
  /** Sans relevé récent : il s'estompe. */
  stale: boolean;
  world: Vec3;
  /** Au sol : la normale, pour le cacher sur la face qu'on ne voit pas. */
  normal?: Vec3;
  /** Son corps, sinon son système : il s'affiche quand on regarde par là. */
  anchor: string;
};

/** Un lieu placé dans la scène. */
export type LaidOutPlace = StarMapPlace & {
  system: StarMapSystem | null;
  children: string[];
  /** Où il se dessine ; `null` : il n'a pas de position, on le liste seulement. */
  world: Vec3 | null;
  /** Rayon affiché d'un corps, en unités de scène. */
  r: number;
  /** Posé au sol d'un corps : la normale de la surface à cet endroit. */
  normal?: Vec3;
  /** Placé faute de mieux : aucune position connue pour un corps. */
  approx?: boolean;
  /**
   * Une région sans position à elle : posée au milieu de ce qu'elle contient.
   */
  derived?: boolean;
  /** Une région : jusqu'où vont ses lieux depuis son centre, en radians. */
  extent?: number;
  /** Une région : les lieux au sol qu'elle contient, à toute profondeur. */
  groundCount?: number;
};

export const BODY_TYPES: ReadonlySet<PlaceType> = new Set(["planet", "moon"]);

/** Unités de scène pour un milliard de mètres, en racine carrée. */
const SYSTEM_SCALE = 7;

/** En deçà de tant de rayons du corps, un point de l'espace est en orbite. */
const ORBIT_RADII = 15;

/** Sous 2 % du rayon d'altitude, un lieu est au sol. */
const GROUND_ALTITUDE = 0.02;

/**
 * Un repère au sol flotte juste au-dessus de la sphère : assez pour ne pas
 * s'y enfoncer entre deux facettes, trop peu pour glisser sur la texture
 * quand on la regarde de près.
 */
const GROUND_LIFT = 1.0015;

/** Deux planètes plus proches que ça dans la scène se gêneraient : on écarte. */
const MIN_PLANET_GAP = 6;

const toScene = (x: number, y: number, z: number): Vec3 => [x, z, -y];

const length = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (v: Vec3, s: number): Vec3 => [v[0] * s, v[1] * s, v[2] * s];
const unit = (v: Vec3): Vec3 => {
  const l = length(v);
  return l > 0 ? scale(v, 1 / l) : [1, 0, 0];
};

/** Rayon affiché d'un corps de `radius` mètres. */
export function bodyRadius(radius?: number): number {
  return radius && radius > 0 ? 0.8 * (radius / 1e6) ** 0.45 : 0.45;
}

/** Une distance au soleil, en mètres, dans la scène. */
function systemDistance(metres: number): number {
  return SYSTEM_SCALE * Math.sqrt(metres / 1e9);
}

/** La distance d'une lune à sa planète, dans la scène. */
function moonDistance(metres: number, parentR: number): number {
  return parentR + 0.9 + 1.5 * Math.sqrt(metres / 1e7);
}

/** La distance d'un lieu au centre de son corps, dans la scène. */
function altitudeDistance(altitude: number, radius: number, r: number): number {
  if (altitude < radius * GROUND_ALTITUDE) return r * GROUND_LIFT;
  return r * (1.15 + 0.5 * Math.log2(1 + altitude / radius));
}

/** Un angle stable tiré d'un slug, pour placer ce qui n'a pas de position. */
function angleOf(slug: string): number {
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return (((hash >>> 0) % 3600) / 3600) * Math.PI * 2;
}

function rotateAround(point: Vec3, center: Vec3, angle: number): Vec3 {
  const dx = point[0] - center[0];
  const dz = point[2] - center[2];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [center[0] + dx * c - dz * s, point[1], center[2] + dx * s + dz * c];
}

export function isStarMapSystem(slug: string): slug is StarMapSystem {
  return (STAR_MAP_SYSTEMS as readonly string[]).includes(slug);
}

/** Place tous les lieux dans la scène. */
export function layoutStarMap(
  places: StarMapPlace[],
): Map<string, LaidOutPlace> {
  const out = new Map<string, LaidOutPlace>();
  for (const place of places) {
    out.set(place.slug, {
      ...place,
      system: null,
      children: [],
      world: null,
      r: 0,
    });
  }
  for (const place of out.values()) {
    if (place.parentSlug) out.get(place.parentSlug)?.children.push(place.slug);
  }

  // Le système de chaque lieu, en remontant.
  const systemOf = (place: LaidOutPlace): StarMapSystem | null => {
    let current: LaidOutPlace | undefined = place;
    for (let depth = 0; current && depth < 12; depth++) {
      if (isStarMapSystem(current.slug)) return current.slug;
      current = current.parentSlug ? out.get(current.parentSlug) : undefined;
    }
    return null;
  };
  for (const place of out.values()) place.system = systemOf(place);

  for (const system of STAR_MAP_SYSTEMS) {
    const root = out.get(system);
    if (root) {
      root.world = SYSTEM_LOOK[system].center;
      root.r = 3;
    }
  }

  // Le corps le plus proche au-dessus d'un lieu dans l'arbre.
  const bodyAbove = (place: LaidOutPlace): LaidOutPlace | undefined => {
    let current = place.parentSlug ? out.get(place.parentSlug) : undefined;
    while (current && !BODY_TYPES.has(current.type)) {
      current = current.parentSlug ? out.get(current.parentSlug) : undefined;
    }
    return current;
  };

  // Planètes d'abord, lunes ensuite : une lune se place depuis sa planète.
  const bodies = [...out.values()].filter(
    (place) => place.system && BODY_TYPES.has(place.type),
  );
  const planets = bodies.filter((body) => !bodyAbove(body));
  const moons = bodies.filter((body) => bodyAbove(body));

  for (const planet of planets) {
    const center = SYSTEM_LOOK[planet.system!].center;
    planet.r = bodyRadius(planet.radius);
    if (planet.at && !planet.at.body) {
      const v = toScene(planet.at.x, planet.at.y, planet.at.z);
      planet.world = add(center, scale(unit(v), systemDistance(length(v))));
    }
  }
  // Sans position, une planète prend une orbite à part, au-delà des autres.
  const unplaced = planets.filter((planet) => !planet.world);
  unplaced.forEach((planet, index) => {
    const center = SYSTEM_LOOK[planet.system!].center;
    const distance = 30 + index * 6;
    const angle = angleOf(planet.slug);
    planet.world = add(center, [
      Math.cos(angle) * distance,
      0,
      Math.sin(angle) * distance,
    ]);
    planet.approx = true;
  });
  // Deux planètes collées (Pyro IV et Pyro V chez starmap.space) : on écarte
  // la seconde sur son orbite, pour que chacune se lise.
  for (let i = 0; i < planets.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = planets[i];
      const b = planets[j];
      if (a.system !== b.system) continue;
      const center = SYSTEM_LOOK[a.system!].center;
      const gap = length(add(a.world!, scale(b.world!, -1)));
      if (gap < MIN_PLANET_GAP) {
        const orbit = Math.max(
          1,
          Math.hypot(a.world![0] - center[0], a.world![2] - center[2]),
        );
        a.world = rotateAround(
          a.world!,
          center,
          (MIN_PLANET_GAP * 1.5) / orbit,
        );
      }
    }
  }

  for (const moon of moons) {
    const parent = bodyAbove(moon)!;
    moon.r = bodyRadius(moon.radius);
    if (!parent.world) continue;
    if (moon.at && !moon.at.body && parent.at && !parent.at.body) {
      const v = toScene(
        moon.at.x - parent.at.x,
        moon.at.y - parent.at.y,
        moon.at.z - parent.at.z,
      );
      moon.world = add(
        parent.world,
        scale(unit(v), moonDistance(length(v), parent.r)),
      );
    } else {
      const angle = angleOf(moon.slug);
      const distance = moonDistance(6e7, parent.r);
      moon.world = add(parent.world, [
        Math.cos(angle) * distance,
        0,
        Math.sin(angle) * distance,
      ]);
      moon.approx = true;
    }
  }

  // Le reste : au sol ou en orbite d'un corps, ou dans l'espace du système.
  for (const place of out.values()) {
    if (!place.system || place.world || !place.at || BODY_TYPES.has(place.type))
      continue;
    const found = locatePoint(out, place.system, place.at);
    if (found) {
      place.world = found.world;
      if (found.normal) place.normal = found.normal;
    }
  }

  placeRegions(out);
  return out;
}

/** Le corps d'un lieu : le premier au-dessus de lui dans l'arbre. */
export function bodyOf(
  places: Map<string, LaidOutPlace>,
  place: LaidOutPlace,
): LaidOutPlace | undefined {
  let current = place.parentSlug ? places.get(place.parentSlug) : undefined;
  for (let depth = 0; current && depth < 12; depth++) {
    if (BODY_TYPES.has(current.type)) return current;
    current = current.parentSlug ? places.get(current.parentSlug) : undefined;
  }
  return undefined;
}

/** L'angle entre deux directions unitaires, en radians. */
export function angleBetween(a: Vec3, b: Vec3): number {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

/**
 * Les régions (secteurs, groupes d'avant-postes) d'après ce qu'elles
 * contiennent : leur étendue, pour les cadrer et les entourer, et leur centre
 * quand la base ne leur en donne pas. Sur Nyx I, c'est le cas de tous les
 * grands groupes : sans cela, on ne pourrait ni les voir ni y aller.
 */
function placeRegions(places: Map<string, LaidOutPlace>) {
  const inside = new Map<LaidOutPlace, Vec3[]>();
  for (const place of places.values()) {
    if (!place.normal || place.type === "region" || place.marker) continue;
    const body = bodyOf(places, place);
    let current = place.parentSlug ? places.get(place.parentSlug) : undefined;
    while (current && current !== body) {
      if (current.type === "region") {
        const list = inside.get(current);
        if (list) list.push(place.normal);
        else inside.set(current, [place.normal]);
      }
      current = current.parentSlug ? places.get(current.parentSlug) : undefined;
    }
  }
  for (const [region, normals] of inside) {
    region.groundCount = normals.length;
    if (!region.world) {
      const body = bodyOf(places, region);
      const sum = normals.reduce(add, [0, 0, 0]);
      // Répartis tout autour du corps, ses lieux n'ont pas de milieu.
      if (!body?.world || length(sum) < 1e-3 * normals.length) continue;
      region.normal = unit(sum);
      region.world = add(
        body.world,
        scale(region.normal, body.r * GROUND_LIFT),
      );
      region.derived = true;
    }
    const center = region.normal;
    if (center) {
      region.extent = Math.max(
        ...normals.map((normal) => angleBetween(center, normal)),
      );
    }
  }
}

/** La latitude et la longitude d'un point au sol, depuis sa normale. */
export function geoOfNormal(normal: Vec3): LatLon {
  // L'inverse de `toScene`.
  const [x, y, z] = normal;
  const { lat, lon } = geoOfPoint({ x, y: -z, z: y }, 1);
  return { lat, lon };
}

/** Un lieu voisin d'un autre au sol du même corps : à quelle distance, vers où. */
export type NearbyPlace = {
  place: LaidOutPlace;
  /** Mètres au sol, sur le grand cercle. */
  distance: number;
  /** Degrés, nord 0°, est 90°. */
  heading: number;
};

/**
 * Les lieux et marqueurs les plus proches d'un point au sol, sans les régions.
 * `within` : la distance au-delà de laquelle on ne cherche plus, en radians.
 */
export function nearbyPlaces(
  places: Map<string, LaidOutPlace>,
  from: LaidOutPlace,
  {
    limit,
    within = Math.PI,
    admit = () => true,
  }: {
    limit: number;
    within?: number;
    admit?: (place: LaidOutPlace) => boolean;
  },
): NearbyPlace[] {
  const body = bodyOf(places, from);
  if (!body || !from.normal) return [];
  const radius = body.radius ?? 1e6;
  const origin = geoOfNormal(from.normal);
  const found: NearbyPlace[] = [];
  for (const place of places.values()) {
    if (
      place === from ||
      !place.normal ||
      place.type === "region" ||
      place.system !== from.system ||
      angleBetween(place.normal, from.normal) > within ||
      bodyOf(places, place) !== body ||
      !admit(place)
    )
      continue;
    const geo = geoOfNormal(place.normal);
    found.push({
      place,
      distance: groundDistance(origin, geo, radius),
      heading: headingTo(origin, geo),
    });
  }
  return found.sort((a, b) => a.distance - b.distance).slice(0, limit);
}

/**
 * Où un point se dessine dans une carte déjà placée : au sol ou en orbite d'un
 * corps, ou dans l'espace de son système. `null` quand son corps n'est pas sur
 * la carte. Sert aux lieux, et aux joueurs que la carte suit en direct.
 */
export function locatePoint(
  places: Map<string, LaidOutPlace>,
  system: StarMapSystem,
  at: NonNullable<StarMapPlace["at"]>,
): { world: Vec3; normal?: Vec3 } | null {
  let body: LaidOutPlace | undefined;
  let local: Vec3 | null = null;
  if (at.body) {
    body = places.get(at.body);
    local = [at.x, at.y, at.z];
  } else {
    // Un point du système tout près d'un corps : il est en orbite autour.
    for (const candidate of places.values()) {
      if (
        candidate.system !== system ||
        !BODY_TYPES.has(candidate.type) ||
        !candidate.world ||
        !candidate.at ||
        candidate.at.body ||
        !candidate.radius
      )
        continue;
      const d: Vec3 = [
        at.x - candidate.at.x,
        at.y - candidate.at.y,
        at.z - candidate.at.z,
      ];
      if (length(d) < candidate.radius * ORBIT_RADII) {
        body = candidate;
        local = d;
        break;
      }
    }
  }

  if (body?.world && local) {
    const radius = body.radius ?? 1e6;
    const altitude = length(local) - radius;
    const normal = unit(toScene(local[0], local[1], local[2]));
    const world = add(
      body.world,
      scale(normal, altitudeDistance(altitude, radius, body.r)),
    );
    return altitude < radius * GROUND_ALTITUDE ? { world, normal } : { world };
  }
  if (at.body) return null;
  const v = toScene(at.x, at.y, at.z);
  return {
    world: add(
      SYSTEM_LOOK[system].center,
      scale(unit(v), systemDistance(length(v))),
    ),
  };
}
