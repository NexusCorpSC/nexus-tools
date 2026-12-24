/**
 * Ce qui se pose au sol d'un corps : ses lieux en nuage de points, ses
 * régions en cercles. Un relevé par corps, que la scène interroge pour savoir
 * ce qui se trouve sous le pointeur.
 */

import * as THREE from "three";
import {
  BODY_TYPES,
  MARKER_COLOR,
  angleBetween,
  bodyOf,
  type LaidOutPlace,
  type Vec3,
} from "@/lib/star-map-layout";

/** Une région sans étendue (un seul avant-poste) se lit comme un petit cercle. */
export const MIN_REGION_ANGLE = 0.012;

/** Le cercle d'une région passe un peu au large de ses lieux. */
const RING_MARGIN = 1.12;

export type GroundRegion = {
  place: LaidOutPlace;
  normal: Vec3;
  /** Son rayon au sol, en radians, marge comprise. */
  angle: number;
  /** Une région dans une région (un groupe d'avant-postes dans son secteur). */
  nested: boolean;
  /** Elle contient d'autres régions : un secteur. */
  sector: boolean;
  ring: THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial> | null;
};

export type Ground = {
  body: LaidOutPlace;
  center: THREE.Vector3;
  /** Les lieux et marqueurs, sans les régions. */
  points: LaidOutPlace[];
  /** Ceux qui se dessinent, une fois les calques masqués retirés. */
  shown: LaidOutPlace[];
  regions: Map<string, GroundRegion>;
  cloud: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
};

type Track = <T extends { dispose(): void }>(thing: T) => T;

/** Un cercle posé sur la sphère, dans le repère du corps. */
function ringPoints(normal: Vec3, angle: number, r: number): THREE.Vector3[] {
  const n = new THREE.Vector3(...normal);
  const u = new THREE.Vector3(0, 1, 0).cross(n);
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
  u.normalize();
  const v = n.clone().cross(u);
  const points: THREE.Vector3[] = [];
  const segments = 96;
  for (let index = 0; index < segments; index++) {
    const turn = (index / segments) * Math.PI * 2;
    points.push(
      n
        .clone()
        .multiplyScalar(Math.cos(angle))
        .addScaledVector(u, Math.sin(angle) * Math.cos(turn))
        .addScaledVector(v, Math.sin(angle) * Math.sin(turn))
        .multiplyScalar(r * 1.0018),
    );
  }
  return points;
}

export function buildGrounds(
  places: Map<string, LaidOutPlace>,
  scene: THREE.Scene,
  dot: THREE.Texture,
  track: Track,
): Map<string, Ground> {
  const grounds = new Map<string, Ground>();
  const onBody = new Map<LaidOutPlace, LaidOutPlace[]>();
  for (const place of places.values()) {
    if (!place.normal || !place.world || BODY_TYPES.has(place.type)) continue;
    const body = bodyOf(places, place);
    if (!body?.world) continue;
    const list = onBody.get(body);
    if (list) list.push(place);
    else onBody.set(body, [place]);
  }

  for (const [body, list] of onBody) {
    // Les positions se comptent depuis le centre du corps : en coordonnées de
    // scène, la précision des cartes graphiques ferait trembler les points
    // quand on s'approche du sol.
    const center = new THREE.Vector3(...body.world!);
    const points = list.filter((place) => place.type !== "region");
    const geometry = track(new THREE.BufferGeometry());
    for (const [name, size] of [
      ["position", 3],
      ["color", 4],
    ] as const) {
      geometry.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(points.length * size), size),
      );
    }
    geometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(),
      body.r * 1.1,
    );
    const cloud = new THREE.Points(
      geometry,
      track(
        new THREE.PointsMaterial({
          size: 6,
          map: dot,
          transparent: true,
          sizeAttenuation: false,
          vertexColors: true,
          depthWrite: false,
        }),
      ),
    );
    cloud.position.copy(center);
    scene.add(cloud);

    const regions = new Map<string, GroundRegion>();
    for (const place of list) {
      if (place.type !== "region") continue;
      const angle = Math.max(
        MIN_REGION_ANGLE,
        (place.extent ?? 0) * RING_MARGIN,
      );
      let ring: GroundRegion["ring"] = null;
      if ((place.groundCount ?? 0) > 1) {
        ring = new THREE.LineLoop(
          track(
            new THREE.BufferGeometry().setFromPoints(
              ringPoints(place.normal!, angle, body.r),
            ),
          ),
          track(
            new THREE.LineBasicMaterial({
              color: "#d6ecff",
              transparent: true,
              opacity: 0,
              depthWrite: false,
            }),
          ),
        );
        ring.position.copy(center);
        ring.visible = false;
        scene.add(ring);
      }
      regions.set(place.slug, {
        place,
        normal: place.normal!,
        angle,
        nested: places.get(place.parentSlug ?? "")?.type === "region",
        sector: place.children.some(
          (slug) => places.get(slug)?.type === "region",
        ),
        ring,
      });
    }
    grounds.set(body.slug, {
      body,
      center,
      points,
      shown: points,
      regions,
      cloud,
    });
  }
  return grounds;
}

const tint = new THREE.Color();

/**
 * Redessine le nuage d'un corps : les lieux qui passent `isShown`, chacun
 * avec l'opacité que rend `alphaOf`.
 */
export function paintGround(
  ground: Ground,
  isShown: (place: LaidOutPlace) => boolean,
  alphaOf: (place: LaidOutPlace) => number,
) {
  const { geometry } = ground.cloud;
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const color = geometry.getAttribute("color") as THREE.BufferAttribute;
  ground.shown = ground.points.filter(isShown);
  ground.shown.forEach((place, index) => {
    const [x, y, z] = place.world!;
    position.setXYZ(
      index,
      x - ground.center.x,
      y - ground.center.y,
      z - ground.center.z,
    );
    tint.set(
      place.marker?.color ?? MARKER_COLOR[place.type] ?? MARKER_COLOR.outpost,
    );
    color.setXYZW(index, tint.r, tint.g, tint.b, alphaOf(place));
  });
  geometry.setDrawRange(0, ground.shown.length);
  position.needsUpdate = true;
  color.needsUpdate = true;
}

/** La plus petite région qui contient cette direction, parmi celles admises. */
export function regionAt(
  ground: Ground,
  direction: Vec3,
  admit: (region: GroundRegion) => boolean,
): GroundRegion | undefined {
  let best: GroundRegion | undefined;
  for (const region of ground.regions.values()) {
    if (!region.ring || (best && best.angle <= region.angle)) continue;
    if (angleBetween(region.normal, direction) > region.angle) continue;
    if (admit(region)) best = region;
  }
  return best;
}
