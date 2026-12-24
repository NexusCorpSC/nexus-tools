/**
 * La scène 3D de la Star Map : Three.js, les étiquettes en DOM par-dessus, la
 * caméra qui vole d'un lieu à l'autre. Impérative à dessein : React tient le
 * lieu regardé et le panneau, cette scène ne fait que dessiner et signaler un
 * clic. Chargée à la demande (`import()`), comme Three.js.
 */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  BODY_TYPES,
  MARKER_COLOR,
  PRIVATE_MARKER_COLOR,
  STAR_MAP_LANES,
  STAR_MAP_SYSTEMS,
  SYSTEM_LOOK,
  bodyOf,
  markerShape,
  type LaidOutPlace,
  type StarMapPlayer,
  type StarMapSurface,
  type StarMapSystem,
  type Vec3,
} from "@/lib/star-map-layout";
import { BIOMES, type Biome } from "@/lib/star-map-biomes";
import { bodyLook, hashOf } from "@/lib/star-map-bodies";
import {
  buildGrounds,
  paintGround,
  regionAt,
  type Ground,
  type GroundRegion,
} from "./scene-ground";
import { arrangeLabels, groupPoints, type LabelBox } from "./scene-labels";
import {
  BODY_FRAGMENT,
  BODY_VERTEX,
  RING_FRAGMENT,
  RING_VERTEX,
  SKY_FRAGMENT,
  TEXTURED_FRAGMENT,
  TEXTURED_VERTEX,
} from "./scene-shaders";

export type StarMapScene = {
  /** Regarder un lieu ; `null` : les trois systèmes. */
  focus(slug: string | null, instant?: boolean): void;
  /** Le nombre de lots sous chaque lieu, pour les pastilles. */
  setCounts(counts: Map<string, number>): void;
  /** Les lieux que les calques masquent ; celui qu'on regarde se montre toujours. */
  setHidden(hidden: ReadonlySet<string>): void;
  /**
   * Met un climat en avant sur le globe regardé : le reste du sol s'éteint,
   * et seuls les lieux de `slugs` (régions comprises) ressortent.
   */
  setEmphasis(biome: Biome | null, slugs: ReadonlySet<string> | null): void;
  /** Désigne un lieu depuis le panneau, sans y aller. */
  highlight(slug: string | null): void;
  /** Se rapprocher (moins de 1) ou s'éloigner (plus de 1). */
  zoomBy(factor: number): void;
  /** Revenir au cadrage du lieu regardé. */
  recenter(): void;
  /** Les joueurs en jeu, à leur dernière position ; remplace les précédents. */
  setPlayers(players: StarMapPlayer[], selected: string | null): void;
  /** La place que le panneau prend à droite et en bas, en pixels. */
  setInset(right: number, bottom: number): void;
  dispose(): void;
};

type Options = {
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  places: Map<string, LaidOutPlace>;
  /** La barre d'échelle, que la scène remplit et cache. */
  scaleBar: HTMLElement;
  formatMetres: (metres: number) => string;
  typeLabel: (place: LaidOutPlace) => string;
  /** « 14 marqueurs », pour une bulle. */
  markersLabel: (count: number) => string;
  onSelect: (slug: string | null) => void;
  /** Un clic sur un joueur, par son id. */
  onPlayer: (id: string) => void;
  /**
   * La texture réelle des corps qui ont une carte de surface, par slug :
   * longitude −180° à gauche, dans le repère du NPS.
   */
  textures?: Record<string, StarMapSurface>;
};

/** Une couleur prise telle quelle, sans conversion : les shaders écrivent en sRGB. */
const raw = (hex: string) =>
  new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);

function glowTexture(stops: [number, string][]): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([offset, color]) => gradient.addColorStop(offset, color));
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function flareTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.translate(256, 256);
  context.globalCompositeOperation = "lighter";
  for (const [reach, width, alpha] of [
    [250, 3, 0.55],
    [180, 1.5, 0.35],
  ]) {
    for (const angle of [0, Math.PI / 2]) {
      context.save();
      context.rotate(angle);
      const gradient = context.createLinearGradient(-reach, 0, reach, 0);
      gradient.addColorStop(0, "rgba(255,255,255,0)");
      gradient.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = gradient;
      context.fillRect(-reach, -width, reach * 2, width * 2);
      context.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const UNIVERSE_TARGET = new THREE.Vector3(0, -10, -20);
const UNIVERSE_DISTANCE = 820;

export function createStarMap({
  canvas,
  labels,
  places,
  scaleBar,
  formatMetres,
  typeLabel,
  markersLabel,
  onSelect,
  onPlayer,
  textures,
}: Options): StarMapScene {
  const V = THREE.Vector3;
  const world = (place: LaidOutPlace) => new V(...place.world!);
  const get = (slug?: string) => (slug ? places.get(slug) : undefined);
  const ancestors = (place: LaidOutPlace) => {
    const chain: LaidOutPlace[] = [];
    let current: LaidOutPlace | undefined = place;
    while (current && chain.length < 12) {
      chain.unshift(current);
      current = get(current.parentSlug);
    }
    return chain;
  };
  /** Le lieu dessiné le plus proche, en remontant : un magasin se regarde depuis sa ville. */
  const drawn = (place: LaidOutPlace) => {
    let current: LaidOutPlace | undefined = place;
    while (current && !current.world) current = get(current.parentSlug);
    return current;
  };

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.005, 20000);
  camera.position.set(0, 420, 760);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  // Clic gauche pour tourner, clic droit pour déplacer, molette pour zoomer.
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };
  controls.screenSpacePanning = true;
  controls.rotateSpeed = 0.6;
  controls.minPolarAngle = 0.15;
  controls.maxPolarAngle = Math.PI - 0.15;
  controls.target.copy(UNIVERSE_TARGET);

  const disposables: { dispose(): void }[] = [renderer, controls];
  const track = <T extends { dispose(): void }>(thing: T) => {
    disposables.push(thing);
    return thing;
  };

  // ── Ciel : nébuleuse procédurale teintée par le système regardé ──
  const skyUniforms = {
    uA: { value: raw("#1b3a8a") },
    uB: { value: raw("#0c6f8a") },
    uC: { value: raw("#5a1f6e") },
  };
  const sky = new THREE.Mesh(
    track(new THREE.SphereGeometry(6000, 64, 32)),
    track(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: skyUniforms,
        vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: SKY_FRAGMENT,
      }),
    ),
  );
  sky.renderOrder = -10;
  scene.add(sky);
  {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let index = 0; index < count; index++) {
      const t = random() * Math.PI * 2;
      const u = random() * 2 - 1;
      const y = random() < 0.5 ? u * 0.35 : u;
      const ring = Math.sqrt(1 - y * y);
      positions.set(
        [5000 * ring * Math.cos(t), 5000 * y, 5000 * ring * Math.sin(t)],
        index * 3,
      );
      const tint = random();
      const base =
        tint < 0.2 ? [1, 0.82, 0.65] : tint < 0.4 ? [0.7, 0.82, 1] : [1, 1, 1];
      const bright = 0.4 + random() * 0.6;
      colors.set(
        base.map((value) => value * bright),
        index * 3,
      );
    }
    const geometry = track(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const stars = new THREE.Points(
      geometry,
      track(
        new THREE.PointsMaterial({
          size: 1.6,
          sizeAttenuation: false,
          vertexColors: true,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
        }),
      ),
    );
    stars.renderOrder = -9;
    sky.add(stars);
  }

  const glow = track(
    glowTexture([
      [0, "rgba(255,255,255,1)"],
      [0.12, "rgba(255,255,255,0.65)"],
      [0.35, "rgba(255,255,255,0.16)"],
      [1, "rgba(255,255,255,0)"],
    ]),
  );
  const dot = track(
    glowTexture([
      [0, "rgba(255,255,255,1)"],
      [0.45, "rgba(255,255,255,0.9)"],
      [0.6, "rgba(255,255,255,0)"],
      [1, "rgba(255,255,255,0)"],
    ]),
  );
  // Au sol, un liseré sombre détache le point des textures claires.
  const groundDot = track(
    glowTexture([
      [0, "rgba(255,255,255,1)"],
      [0.55, "rgba(255,255,255,1)"],
      [0.66, "rgba(10,18,28,0.9)"],
      [0.88, "rgba(10,18,28,0.75)"],
      [1, "rgba(10,18,28,0)"],
    ]),
  );
  const flare = track(flareTexture());
  const sprite = (
    texture: THREE.Texture,
    color: THREE.ColorRepresentation,
    size: number,
    opacity = 1,
  ) => {
    const material = track(
      new THREE.SpriteMaterial({
        map: texture,
        color,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        opacity,
      }),
    );
    const object = new THREE.Sprite(material);
    object.scale.setScalar(size);
    return object;
  };

  // ── Étoiles, une par système ──
  const starWorld = new Map<StarMapSystem, THREE.Vector3>();
  const meshes: THREE.Object3D[] = [];
  /**
   * La sphère des corps qui ont une texture réelle, laissée sans rotation :
   * les lieux au sol sont posés dans le repère du corps, la texture aussi.
   */
  const bodies = new Map<string, THREE.Mesh>();
  /** Ce que l'altitude et le climat choisi changent à l'allure d'un corps. */
  const closeUps = new Map<
    string,
    { closeUp: { value: number }; biome: { value: number } }
  >();
  let disposed = false;
  const sphere = track(new THREE.SphereGeometry(1, 72, 48));
  // Un corps dont on parcourt la surface de près montre moins ses facettes.
  const fineSphere = track(new THREE.SphereGeometry(1, 192, 128));
  for (const system of STAR_MAP_SYSTEMS) {
    const look = SYSTEM_LOOK[system];
    const center = new V(...look.center);
    starWorld.set(system, center);
    if (!places.has(system)) continue;
    const color = new THREE.Color(look.color);
    const size = system === "nyx" ? 2.6 : 3.2;
    const core = new THREE.Mesh(
      sphere,
      track(
        new THREE.MeshBasicMaterial({
          color: color.clone().lerp(new THREE.Color(1, 1, 1), 0.7),
        }),
      ),
    );
    core.scale.setScalar(size * 0.38);
    core.position.copy(center);
    core.userData.slug = system;
    scene.add(core);
    meshes.push(core);
    for (const [texture, factor, opacity] of [
      [glow, 7, 1],
      [glow, 26, 0.35],
      [flare, 16, 0.55],
    ] as const) {
      const object = sprite(texture, color, size * factor, opacity);
      object.position.copy(center);
      scene.add(object);
    }
  }

  // ── Planètes et lunes ──
  for (const place of places.values()) {
    if (!BODY_TYPES.has(place.type) || !place.world || !place.system) continue;
    const look = bodyLook(place.slug, place.type);
    const seed = (hashOf(place.slug) % 1000) / 100;
    // La lumière de l'étoile, à peine teintée : les couleurs du corps restent celles du jeu.
    const tint = new THREE.Color(SYSTEM_LOOK[place.system].color).lerp(
      new THREE.Color(1, 1, 1),
      0.78,
    );
    const starCol = new THREE.Color().setRGB(
      tint.r,
      tint.g,
      tint.b,
      THREE.LinearSRGBColorSpace,
    );
    const closeUp = { closeUp: { value: 0 }, biome: { value: -1 } };
    closeUps.set(place.slug, closeUp);
    const mesh = new THREE.Mesh(
      textures?.[place.slug] ? fineSphere : sphere,
      track(
        new THREE.ShaderMaterial({
          vertexShader: BODY_VERTEX,
          fragmentShader: BODY_FRAGMENT,
          uniforms: {
            r0: { value: raw(look.ramp[0]) },
            r1: { value: raw(look.ramp[1]) },
            r2: { value: raw(look.ramp[2]) },
            patchCol: { value: raw(look.patches?.color ?? "#000000") },
            patchCover: { value: look.patches?.cover ?? 0 },
            cloudCol: { value: raw(look.clouds?.color ?? "#f4f6f8") },
            cloudCover: { value: look.clouds?.cover ?? 0 },
            gas: { value: look.kind === "gas" ? 1 : 0 },
            scale: { value: look.scale ?? 2.5 },
            swirl: { value: look.swirl ?? 0 },
            bands: { value: look.bands ?? 0 },
            ice: { value: look.ice ?? 0 },
            lights: { value: look.lights ?? 0 },
            glow: { value: look.glow ?? 0 },
            atmo: {
              value: look.atmosphere
                ? raw(look.atmosphere.color).multiplyScalar(
                    0.8 * (look.atmosphere.strength ?? 1),
                  )
                : raw("#000000"),
            },
            starPos: { value: starWorld.get(place.system) },
            starCol: { value: starCol },
            seed: { value: seed },
            closeUp: closeUp.closeUp,
          },
        }),
      ),
    );
    // L'axe penche un peu, l'anneau avec ; la longitude varie d'un corps à l'autre.
    // Un corps qui recevra sa vraie texture reste dans le repère de ses lieux
    // dès le départ : il ne bascule pas quand la texture arrive. Un corps à
    // anneau garde son allure : il n'a pas de carte (géantes gazeuses).
    if (textures?.[place.slug] && !look.ring) {
      bodies.set(place.slug, mesh);
    } else {
      mesh.rotation.set(0, seed * 0.6, ((look.tilt ?? 0) * Math.PI) / 180);
    }
    if (look.ring) {
      const { inner, outer, color, opacity = 0.6 } = look.ring;
      const ring = new THREE.Mesh(
        track(new THREE.RingGeometry(inner, outer, 160, 1)),
        track(
          new THREE.ShaderMaterial({
            vertexShader: RING_VERTEX,
            fragmentShader: RING_FRAGMENT,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            uniforms: {
              color: { value: raw(color) },
              starCol: { value: starCol },
              inner: { value: inner },
              outer: { value: outer },
              opacity: { value: opacity },
              seed: { value: seed },
            },
          }),
        ),
      );
      ring.rotation.x = -Math.PI / 2;
      mesh.add(ring);
    }
    mesh.scale.setScalar(place.r);
    mesh.position.copy(world(place));
    mesh.userData.slug = place.slug;
    scene.add(mesh);
    meshes.push(mesh);
  }

  // ── Les vraies textures, chargées quand on s'approche d'un corps ──
  const textured = new Set<string>();
  const loader = new THREE.TextureLoader();
  const dressBody = (slug: string | null) => {
    const url = slug ? textures?.[slug]?.texture : undefined;
    const mesh = slug ? bodies.get(slug) : undefined;
    if (!slug || !url || !mesh || textured.has(slug)) return;
    textured.add(slug);
    const dress = (texture: THREE.Texture) => {
      if (disposed) {
        texture.dispose();
        return;
      }
      // La texture est en sRGB, comme ce que les shaders écrivent : rien à convertir.
      texture.colorSpace = THREE.NoColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      track(texture);
      const previous = mesh.material as THREE.ShaderMaterial;
      mesh.material = track(
        new THREE.ShaderMaterial({
          vertexShader: TEXTURED_VERTEX,
          fragmentShader: TEXTURED_FRAGMENT,
          uniforms: {
            map: { value: texture },
            starPos: previous.uniforms.starPos,
            starCol: previous.uniforms.starCol,
            atmo: previous.uniforms.atmo,
            ...closeUps.get(slug),
          },
        }),
      );
    };
    // Un échec de réseau ne condamne pas le corps à son allure procédurale :
    // on réessaie la prochaine fois qu'on le regarde.
    loader.load(url, dress, undefined, () => textured.delete(slug));
  };

  // ── Stations : un octaèdre qui luit ──
  const spinning: THREE.Object3D[] = [];
  const octahedron = track(new THREE.OctahedronGeometry(0.06));
  const stationMaterial = track(
    new THREE.MeshBasicMaterial({ color: MARKER_COLOR.station }),
  );
  for (const place of places.values()) {
    if (place.type !== "station" || !place.world || place.normal) continue;
    const mesh = new THREE.Mesh(octahedron, stationMaterial);
    mesh.add(sprite(glow, MARKER_COLOR.station, 0.6, 0.6));
    mesh.position.copy(world(place));
    scene.add(mesh);
    spinning.push(mesh);
  }

  // ── Lieux au sol : un nuage de points et des cercles de région par corps ──
  const grounds = buildGrounds(places, scene, groundDot, track);
  const drawnBody = (place: LaidOutPlace) => bodyOf(places, place);

  // ── Orbites ──
  const circle = (
    center: THREE.Vector3,
    radius: number,
    color: THREE.ColorRepresentation,
    opacity: number,
    segments = 256,
  ) => {
    const points: THREE.Vector3[] = [];
    for (let index = 0; index <= segments; index++) {
      const angle = (index / segments) * Math.PI * 2;
      points.push(
        new V(
          center.x + Math.cos(angle) * radius,
          center.y,
          center.z + Math.sin(angle) * radius,
        ),
      );
    }
    return new THREE.Line(
      track(new THREE.BufferGeometry().setFromPoints(points)),
      track(
        new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthWrite: false,
        }),
      ),
    );
  };
  for (const place of places.values()) {
    if (!BODY_TYPES.has(place.type) || !place.world || !place.system) continue;
    const parent = drawnBody(place);
    if (parent?.world) {
      scene.add(
        circle(
          world(parent),
          world(place).distanceTo(world(parent)),
          "#9ed0ff",
          0.14,
          128,
        ),
      );
    } else {
      const center = starWorld.get(place.system)!;
      const at = world(place);
      const orbit = circle(
        center,
        Math.hypot(at.x - center.x, at.z - center.z),
        SYSTEM_LOOK[place.system].color,
        0.22,
      );
      orbit.position.y = at.y - center.y;
      scene.add(orbit);
    }
  }

  // ── Couloirs de saut, visibles depuis la vue d'ensemble ──
  const lanes: THREE.Line[] = [];
  for (const [from, to] of STAR_MAP_LANES) {
    const a = starWorld.get(from)!;
    const b = starWorld.get(to)!;
    const middle = a
      .clone()
      .add(b)
      .multiplyScalar(0.5)
      .add(new V(0, 40, 0));
    const curve = new THREE.QuadraticBezierCurve3(a, middle, b);
    const line = new THREE.Line(
      track(new THREE.BufferGeometry().setFromPoints(curve.getPoints(120))),
      track(
        new THREE.LineDashedMaterial({
          color: "#9ed0ff",
          dashSize: 8,
          gapSize: 6,
          transparent: true,
          opacity: 0.35,
        }),
      ),
    );
    line.computeLineDistances();
    scene.add(line);
    lanes.push(line);
  }

  // ── Étiquettes : créées la première fois qu'elles se montrent ──
  type Label = {
    el: HTMLElement;
    text: HTMLElement;
    chip: HTMLElement;
    place: LaidOutPlace;
    /** La largeur du nom, estimée une fois : la mesurer coûterait à chaque image. */
    width: number;
  };
  const labelBySlug = new Map<string, Label>();
  /** Les étiquettes montrées à l'image précédente. */
  let shownLabels = new Set<Label>();
  let counts = new Map<string, number>();

  function labelOf(place: LaidOutPlace): Label {
    const known = labelBySlug.get(place.slug);
    if (known) return known;
    const element = document.createElement("button");
    element.type = "button";
    const isSystem = STAR_MAP_SYSTEMS.includes(place.slug as StarMapSystem);
    const region = regionOf(place);
    element.className =
      "star-map-label hidden" +
      (isSystem ? " system" : "") +
      (place.type === "planet" || place.type === "city" ? " major" : "") +
      (place.type === "outpost" && !place.marker ? " minor" : "") +
      (region ? (region.nested ? " cluster" : " sector") : "") +
      (place.private ? " private" : "") +
      (place.marker ? " marker" : "");
    element.setAttribute("aria-label", `${typeLabel(place)} ${place.name}`);
    if (place.marker)
      element.style.setProperty("--marker-color", place.marker.color);
    const marker = document.createElement("i");
    marker.className = place.marker
      ? "star-map-marker pin"
      : place.private
        ? "star-map-marker private"
        : `star-map-marker ${markerShape(place.type)}`;
    marker.style.setProperty(
      "--c",
      place.marker
        ? place.marker.color
        : place.private
          ? PRIVATE_MARKER_COLOR
          : isSystem
            ? SYSTEM_LOOK[place.slug as StarMapSystem].color
            : (MARKER_COLOR[place.type] ?? MARKER_COLOR.planet),
    );
    const text = document.createElement("span");
    text.className = "star-map-text";
    text.textContent = place.name;
    const chip = document.createElement("span");
    chip.className = "star-map-chip";
    element.append(marker, text);
    if (place.groundCount) {
      const count = document.createElement("span");
      count.className = "star-map-count";
      count.textContent = String(place.groundCount);
      element.append(count);
    }
    element.append(chip);
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      onSelect(place.slug);
    });
    element.addEventListener("pointerenter", () => {
      hovered = place.slug;
    });
    element.addEventListener("pointerleave", () => {
      if (hovered === place.slug) hovered = null;
    });
    labels.appendChild(element);
    const letter = isSystem ? 12.5 : place.type === "planet" ? 8.4 : 7;
    const label = {
      el: element,
      text,
      chip,
      place,
      width: 18 + place.name.length * letter + (place.groundCount ? 26 : 0),
    };
    labelBySlug.set(place.slug, label);
    writeCount(label);
    return label;
  }
  function writeCount(label: Label) {
    const count = counts.get(label.place.slug) ?? 0;
    label.chip.hidden = count === 0;
    label.chip.textContent = String(count);
  }

  // Les marqueurs trop serrés pour se lire un à un : une bulle avec leur nombre.
  type Bubble = { el: HTMLElement; members: LaidOutPlace[] };
  const bubbles: Bubble[] = [];
  function bubbleAt(index: number): Bubble {
    if (bubbles[index]) return bubbles[index];
    const element = document.createElement("button");
    element.type = "button";
    element.className = "star-map-label bubble hidden";
    element.append(document.createElement("b"));
    const bubble: Bubble = { el: element, members: [] };
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      openBubble(bubble.members);
    });
    labels.appendChild(element);
    bubbles.push(bubble);
    return bubble;
  }

  // ── Joueurs : leurs étiquettes vivent à part, remplacées à chaque relevé ──
  type PlayerLabel = {
    el: HTMLElement;
    player: StarMapPlayer;
    shown: boolean;
    x: number;
    y: number;
  };
  let playerLabels: PlayerLabel[] = [];
  function setPlayers(players: StarMapPlayer[], selected: string | null) {
    const previous = new Map(
      playerLabels.map((label) => [label.player.id, label]),
    );
    playerLabels = players.map((player) => {
      let label = previous.get(player.id);
      previous.delete(player.id);
      if (!label) {
        const element = document.createElement("button");
        element.type = "button";
        const avatar = document.createElement("i");
        avatar.className = "star-map-player";
        const text = document.createElement("span");
        text.className = "star-map-text";
        element.append(avatar, text);
        element.addEventListener("click", (event) => {
          event.stopPropagation();
          onPlayer(label!.player.id);
        });
        labels.appendChild(element);
        label = { el: element, player, shown: false, x: 0, y: 0 };
      }
      label.player = player;
      const element = label.el;
      element.className =
        `star-map-label player ${player.kind}` +
        (player.stale ? " stale" : "") +
        (player.id === selected ? " selected" : "") +
        " hidden";
      element.setAttribute("aria-label", player.label);
      const avatar = element.firstElementChild as HTMLElement;
      avatar.textContent = player.avatar
        ? ""
        : (player.name.trim()[0] ?? "?").toUpperCase();
      avatar.style.backgroundImage = player.avatar
        ? `url("${player.avatar.replace(/"/g, "%22")}")`
        : "";
      (element.lastElementChild as HTMLElement).textContent = player.name;
      return label;
    });
    previous.forEach((label) => label.el.remove());
  }

  /** Une station posée dans le vide du système, loin de tout corps. */
  function isSpacePoint(place: LaidOutPlace) {
    const body = drawnBody(place);
    return !body?.world || world(place).distanceTo(world(body)) > body.r * 6;
  }

  // ── Navigation ──
  let focusSlug: string | null = null;
  /** Le lieu survolé, sur la carte ou dans le panneau. */
  let hovered: string | null = null;
  let highlighted: string | null = null;
  let hidden: ReadonlySet<string> = new Set();
  /** Les lieux du climat mis en avant ; `null` : tous. */
  let emphasis: ReadonlySet<string> | null = null;
  let biomeIndex = -1;
  let inset = { right: 0, bottom: 0 };
  let skyTarget = ["#1b3a8a", "#0c6f8a", "#5a1f6e"].map(raw);

  /**
   * Le corps dont on parcourt la surface. La caméra tourne alors autour de
   * son centre, comme autour d'un globe : on ne passe jamais sous le sol, et
   * l'altitude règle seule la vitesse, le zoom et ce qui s'écrit.
   */
  let globe: LaidOutPlace | null = null;
  /** L'altitude la plus basse, en rayons : quelques kilomètres. */
  const MIN_ALTITUDE = 0.004;
  let maxAltitude = 20;
  const HALF_FOV_TAN = Math.tan((camera.fov * Math.PI) / 360);
  const altitude = () =>
    globe
      ? camera.position.distanceTo(controls.target) / globe.r - 1
      : Infinity;

  function regionOf(place: LaidOutPlace | undefined) {
    if (!place || place.type !== "region") return undefined;
    const body = drawnBody(place);
    return body && grounds.get(body.slug)?.regions.get(place.slug);
  }
  /** La région du lieu regardé : lui-même, ou celle qui le contient. */
  function focusRegion() {
    let place = get(focusSlug ?? undefined);
    while (place && !BODY_TYPES.has(place.type)) {
      const region = regionOf(place);
      if (region) return region;
      place = get(place.parentSlug);
    }
    return undefined;
  }
  function isUnder(place: LaidOutPlace, slug: string) {
    let current: LaidOutPlace | undefined = place;
    for (let depth = 0; current && depth < 12; depth++) {
      if (current.slug === slug) return true;
      current = get(current.parentSlug);
    }
    return false;
  }
  const isShown = (place: LaidOutPlace) =>
    !hidden.has(place.slug) || place.slug === focusSlug;

  const maxChildDistance = (place: LaidOutPlace) => {
    let max = 0;
    const center = world(place);
    for (const slug of place.children) {
      const child = get(slug);
      if (!child?.world || child.normal) continue;
      // Une station lointaine rattachée à un corps (Checkmate à Pyro I) ne
      // dicte pas le cadrage : elle se trouve à un point de Lagrange.
      if (
        !BODY_TYPES.has(child.type) &&
        BODY_TYPES.has(place.type) &&
        isSpacePoint(child)
      )
        continue;
      max = Math.max(max, world(child).distanceTo(center) + child.r);
    }
    return max;
  };

  /** L'altitude, en rayons, d'où un disque de `angle` radians tient dans la vue. */
  function altitudeToFit(angle: number) {
    const free = Math.min(
      (size.width - inset.right) / size.height,
      (size.height - inset.bottom) / size.height,
      1,
    );
    return Math.min(
      2.5,
      (Math.sin(Math.min(angle, 1.2)) * 1.35) /
        (HALF_FOV_TAN * Math.max(0.35, free)),
    );
  }

  /** L'altitude d'où regarder un lieu au sol. */
  function groundAltitude(place: LaidOutPlace) {
    const region = regionOf(place);
    if (region) return altitudeToFit(region.angle);
    if (place.marker) return 0.08;
    const parent = regionOf(get(place.parentSlug));
    if (!parent) return 0.6;
    // Dans un groupe : d'assez près pour lire ses voisins aussi. On ne
    // s'éloigne pas de ce qu'on regardait déjà de plus près.
    return Math.max(0.02, altitudeToFit(parent.angle) * 0.6);
  }

  function viewFor(place: LaidOutPlace | undefined): {
    target: THREE.Vector3;
    distance: number;
  } {
    if (!place)
      return { target: UNIVERSE_TARGET.clone(), distance: UNIVERSE_DISTANCE };
    if (STAR_MAP_SYSTEMS.includes(place.slug as StarMapSystem)) {
      return {
        target: world(place),
        distance: maxChildDistance(place) * 2.25 + 12,
      };
    }
    if (place.type === "planet")
      return {
        target: world(place),
        distance: Math.max(place.r * 4.6, maxChildDistance(place) * 2.5),
      };
    if (place.type === "moon")
      return {
        target: world(place),
        distance: Math.max(place.r * 4.2, maxChildDistance(place) * 2.4),
      };
    if (place.type === "station")
      return { target: world(place), distance: 1.6 };
    return { target: world(place), distance: 3 };
  }

  let animation: {
    start: number;
    duration: number;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromDistance: number;
    toDistance: number;
    fromDirection: THREE.Vector3;
    toDirection: THREE.Vector3;
    /** Autour d'un globe : de combien on s'élève à mi-chemin. */
    hop: number;
  } | null = null;
  /** Le zoom à la molette, en route vers son altitude, ancré sous le pointeur. */
  let zoom: { altitude: number; pointer: THREE.Vector2 | null } | null = null;

  /** Vole jusqu'à cette vue ; d'un coup si l'on préfère moins de mouvement. */
  function flyTo(
    target: THREE.Vector3,
    distance: number,
    direction: THREE.Vector3,
    instant = false,
  ) {
    zoom = null;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (instant || reduced) {
      animation = null;
      controls.target.copy(target);
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.lookAt(target);
      return;
    }
    const fromTarget = controls.target.clone();
    const offset = camera.position.clone().sub(fromTarget);
    const fromDirection = offset.clone().normalize();
    // Même globe, autre endroit : on prend de la hauteur en chemin, d'autant
    // plus que c'est loin, pour voir où l'on va.
    const turn = fromDirection.angleTo(direction);
    const hop =
      globe && fromTarget.distanceTo(target) < 1e-6
        ? Math.min(1.2, turn * 0.7) * globe.r
        : 0;
    animation = {
      start: performance.now(),
      duration: hop > 0 ? 700 + Math.min(700, turn * 900) : 1300,
      fromTarget,
      toTarget: target,
      fromDistance: offset.length(),
      toDistance: distance,
      fromDirection,
      toDirection: direction,
      hop,
    };
  }

  function focus(slug: string | null, instant = false) {
    const place = slug ? places.get(slug) : undefined;
    focusSlug = place?.slug ?? null;
    const shown = place ? drawn(place) : undefined;
    // Regarder un lieu au sol, c'est aussi regarder son corps.
    let body = place;
    while (body && !BODY_TYPES.has(body.type)) body = get(body.parentSlug);
    dressBody(body?.slug ?? null);

    const previous = globe;
    globe =
      shown && body?.world && (shown === body || shown.normal) ? body : null;
    controls.enablePan = !globe;
    controls.mouseButtons.RIGHT = globe ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    controls.touches.TWO = globe
      ? THREE.TOUCH.DOLLY_ROTATE
      : THREE.TOUCH.DOLLY_PAN;
    controls.minPolarAngle = globe ? 0.03 : 0.15;
    controls.maxPolarAngle = Math.PI - controls.minPolarAngle;

    const view = viewFor(globe ?? shown);
    if (camera.aspect < 1 && shown)
      view.distance /= Math.max(0.55, camera.aspect * 1.1);
    controls.minDistance = globe
      ? globe.r * (1 + MIN_ALTITUDE)
      : shown
        ? Math.max((shown.r || 0.05) * 1.15, view.distance * 0.08)
        : 200;
    controls.maxDistance = shown ? view.distance * 3.5 : 2400;
    if (globe) maxAltitude = controls.maxDistance / globe.r - 1;

    const offset = camera.position.clone().sub(controls.target);
    let toDirection: THREE.Vector3;
    if (globe && shown?.normal) {
      toDirection = new V(...shown.normal);
      let height = groundAltitude(shown);
      const already = globe === previous && !regionOf(shown);
      if (already) height = Math.min(height, Math.max(altitude(), 0.004));
      view.distance = globe.r * (1 + height);
    } else if (globe && globe === previous) {
      // On remonte au globe sans quitter la face que l'on parcourait.
      toDirection = offset.normalize();
    } else if (globe && shown?.system) {
      toDirection = facing(shown);
    } else {
      toDirection = offset.setY(0);
      if (toDirection.lengthSq() < 1e-4) toDirection.set(0, 0, 1);
      toDirection
        .normalize()
        .multiplyScalar(Math.cos(0.62))
        .add(new V(0, Math.sin(0.62), 0));
    }
    flyTo(view.target, view.distance, toDirection, instant);

    const system = place?.system ?? null;
    skyTarget = (
      system ? SYSTEM_LOOK[system].sky : ["#1b3a8a", "#0c6f8a", "#5a1f6e"]
    ).map(raw);
    refreshCandidates();
    repaint();
  }

  /** De quel côté aborder un corps : ses villes pour une lune, sinon le jour. */
  function facing(body: LaidOutPlace): THREE.Vector3 {
    const ground = grounds.get(body.slug)?.points ?? [];
    const towns = ground.filter(
      (child) => child.type === "city" || child.type === "spaceport",
    );
    const faces = towns.length ? towns : ground;
    const average = new V();
    faces.forEach((child) => average.add(new V(...child.normal!)));
    if (
      body.type === "moon" &&
      average.length() > 0.25 * Math.max(1, faces.length)
    )
      return average
        .normalize()
        .add(new V(0, 0.35, 0))
        .normalize();
    return starWorld
      .get(body.system!)!
      .clone()
      .sub(world(body))
      .setY(0)
      .normalize()
      .applyAxisAngle(new V(0, 1, 0), 0.7)
      .multiplyScalar(Math.cos(0.45))
      .add(new V(0, Math.sin(0.45), 0))
      .normalize();
  }

  /** Ouvre une bulle : se rapproche jusqu'à ce que ses marqueurs se séparent. */
  function openBubble(members: LaidOutPlace[]) {
    if (members.length === 0) return;
    const middle = members
      .reduce((sum, place) => sum.add(world(place)), new V())
      .multiplyScalar(1 / members.length);
    if (globe && members.every((place) => place.normal)) {
      const direction = middle.sub(world(globe)).normalize();
      const angle = Math.max(
        ...members.map((place) => direction.angleTo(new V(...place.normal!))),
      );
      const height = Math.max(MIN_ALTITUDE * 1.5, altitudeToFit(angle));
      // Superposés, ils ne se sépareront pas : autant ouvrir le premier, dont
      // le panneau liste les voisins.
      if (height > altitude() * 0.85) onSelect(members[0].slug);
      else flyTo(world(globe), globe.r * (1 + height), direction);
      return;
    }
    const spread = Math.max(
      ...members.map((place) => world(place).distanceTo(middle)),
    );
    const distance = Math.max(0.6, spread * 4);
    const offset = camera.position.clone().sub(controls.target);
    if (distance > offset.length() * 0.85) onSelect(members[0].slug);
    else {
      controls.minDistance = Math.min(controls.minDistance, distance * 0.3);
      flyTo(middle, distance, offset.normalize());
    }
  }

  const turnAxis = new V();
  function step(now: number) {
    if (!animation) return;
    const t = Math.min(1, (now - animation.start) / animation.duration);
    const e = ease(t);
    const { fromDirection, toDirection, hop } = animation;
    controls.target.lerpVectors(animation.fromTarget, animation.toTarget, e);
    let distance: number;
    if (globe && hop > 0) {
      // L'altitude, pas la distance au centre, s'interpole : l'arrivée se
      // fait en douceur au lieu de tomber sur le sol.
      const { r } = globe;
      const from = Math.max(1e-4, animation.fromDistance / r - 1);
      const to = Math.max(1e-4, animation.toDistance / r - 1);
      const height = Math.exp(Math.log(from) * (1 - e) + Math.log(to) * e);
      distance = r * (1 + height) + hop * Math.sin(Math.PI * e);
    } else {
      distance = Math.exp(
        Math.log(animation.fromDistance) * (1 - e) +
          Math.log(animation.toDistance) * e,
      );
    }
    // On tourne d'une direction à l'autre à vitesse égale, même à l'opposé.
    const turn = fromDirection.angleTo(toDirection);
    const direction = fromDirection.clone();
    turnAxis.crossVectors(fromDirection, toDirection);
    if (turnAxis.lengthSq() < 1e-10) turnAxis.set(0, 1, 0);
    direction.applyAxisAngle(turnAxis.normalize(), turn * e).normalize();
    if (t >= 1) direction.copy(toDirection);
    camera.position.copy(controls.target).addScaledVector(direction, distance);
    camera.lookAt(controls.target);
    if (t >= 1) animation = null;
  }

  // ── Le globe sous le pointeur ──
  const raycaster = new THREE.Raycaster();
  const ball = new THREE.Sphere();
  const hit = new V();
  /** La direction du sol sous un point de l'écran, depuis le centre du globe. */
  function groundUnder(pointer: THREE.Vector2): THREE.Vector3 | null {
    if (!globe) return null;
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    ball.set(controls.target, globe.r);
    if (!raycaster.ray.intersectSphere(ball, hit)) return null;
    return hit.clone().sub(controls.target).normalize();
  }

  const swing = new THREE.Quaternion();
  function stepZoom() {
    if (!zoom || !globe) return;
    const current = Math.max(altitude(), MIN_ALTITUDE);
    const ratio = zoom.altitude / current;
    const next =
      Math.abs(Math.log(ratio)) < 0.004
        ? zoom.altitude
        : current * Math.pow(ratio, 0.22);
    // Le point sous le pointeur y reste : on zoome vers ce qu'on montre.
    const before =
      zoom.pointer && (ratio < 1 || current < 1)
        ? groundUnder(zoom.pointer)
        : null;
    const direction = camera.position.clone().sub(controls.target).normalize();
    camera.position
      .copy(controls.target)
      .addScaledVector(direction, globe.r * (1 + next));
    camera.lookAt(controls.target);
    const after = before && groundUnder(zoom.pointer!);
    if (before && after) {
      swing.setFromUnitVectors(after, before);
      camera.position
        .sub(controls.target)
        .applyQuaternion(swing)
        .add(controls.target);
      camera.lookAt(controls.target);
    }
    if (next === zoom.altitude) zoom = null;
  }

  function zoomTo(height: number, pointer: THREE.Vector2 | null) {
    animation = null;
    zoom = {
      altitude: Math.max(MIN_ALTITUDE, Math.min(maxAltitude, height)),
      pointer,
    };
  }

  // ── Ce qui s'étiquette, selon le lieu regardé ──
  /** Hors du sol : corps, stations, systèmes. Recalculé quand on change de lieu. */
  let candidates: LaidOutPlace[] = [];
  let anchors = new Set<string>();
  function refreshCandidates() {
    const visible = new Set<string>();
    const place = get(focusSlug ?? undefined);
    const host = place && drawn(place);
    if (!host) {
      if (!place) STAR_MAP_SYSTEMS.forEach((slug) => visible.add(slug));
    } else if (STAR_MAP_SYSTEMS.includes(host.slug as StarMapSystem)) {
      host.children.forEach((slug) => visible.add(slug));
    } else {
      // Un lieu au sol ou une station : on voit ce que porte son corps.
      let anchor = host;
      if (
        host.normal ||
        (!BODY_TYPES.has(host.type) && host.type !== "station")
      )
        anchor = drawnBody(host) ?? host;
      if (
        host.type === "station" &&
        !host.children.some((slug) => get(slug)?.world)
      )
        anchor = get(host.parentSlug) ?? host;
      anchor.children.forEach((slug) => visible.add(slug));
      visible.add(anchor.slug);
      if (anchor.type === "moon") {
        const planet = drawnBody(anchor);
        if (planet) {
          visible.add(planet.slug);
          planet.children.forEach((slug) => visible.add(slug));
        }
      }
      ancestors(place!).forEach((ancestor) => {
        if (!STAR_MAP_SYSTEMS.includes(ancestor.slug as StarMapSystem))
          visible.add(ancestor.slug);
      });
      visible.add(host.slug);
    }
    anchors = visible;
    // Les lieux au sol du globe regardé viennent de son relevé, à toute
    // profondeur ; ceux des autres corps ne s'étiquettent pas. Une station en
    // orbite laisse voir ceux du sien.
    const near = groundInView();
    candidates = [...visible]
      .map((slug) => get(slug)!)
      .filter((one) => one?.world && one.system && (!one.normal || !near));
  }

  /** Le relevé du corps qu'on parcourt, ou autour duquel on est en orbite. */
  function groundInView(): Ground | undefined {
    if (globe) return grounds.get(globe.slug);
    const place = get(focusSlug ?? undefined);
    const body = place && drawnBody(place);
    return body && anchors.has(body.slug) ? grounds.get(body.slug) : undefined;
  }

  /** Les nuages de points, aux couleurs du moment. */
  function repaint() {
    const inFocus = focusRegion();
    for (const ground of grounds.values()) {
      const here = ground.body === globe;
      paintGround(ground, isShown, (place) => {
        if (!here) return 0.9;
        if (emphasis && !place.marker && !emphasis.has(place.slug)) return 0.12;
        // Le groupe regardé ressort, les autres restent en repère.
        if (inFocus && !place.marker && !isUnder(place, inFocus.place.slug))
          return 0.45;
        return 1;
      });
    }
  }

  /** Les pixels que couvre un radian de sol, droit sous la caméra. */
  const pixelsPerRadian = (body: LaidOutPlace, center: THREE.Vector3) =>
    size.height /
    (2 *
      HALF_FOV_TAN *
      Math.max(1e-3, camera.position.distanceTo(center) / body.r - 1));

  /**
   * Une région s'annonce tant qu'elle ne remplit pas l'écran ; un groupe,
   * seulement quand son secteur prend assez de place pour le distinguer.
   */
  function regionTier(region: GroundRegion, scale: number) {
    if (region.nested) {
      const parent = regionOf(get(region.place.parentSlug));
      if (parent && parent.angle * scale < 120) return false;
    }
    return true;
  }
  /** Un lieu dans une région se nomme et se choisit quand elle est assez grande. */
  function pointTier(place: LaidOutPlace, scale: number, reach: number) {
    const region = regionOf(get(place.parentSlug));
    return !region || region.angle * scale > reach;
  }

  const projected = new V();
  const toCamera = new V();
  /** Où un point tombe à l'écran ; `null` : derrière, ou hors de la vue. */
  function toScreen(at: Vec3, normal?: Vec3): { x: number; y: number } | null {
    if (normal) {
      // La face cachée d'un corps n'étiquette rien.
      toCamera.copy(camera.position);
      toCamera.x -= at[0];
      toCamera.y -= at[1];
      toCamera.z -= at[2];
      const dot =
        toCamera.x * normal[0] +
        toCamera.y * normal[1] +
        toCamera.z * normal[2];
      if (dot < 0.02 * toCamera.length()) return null;
    }
    projected.set(...at).project(camera);
    if (projected.z > 1) return null;
    const x = (projected.x * 0.5 + 0.5) * size.width;
    const y = (-projected.y * 0.5 + 0.5) * size.height;
    if (x < -50 || x > size.width + 50 || y < -20 || y > size.height + 20)
      return null;
    return { x, y };
  }

  /** Au-delà, écrire plus de noms n'aide plus. */
  const MAX_NAMES = 90;

  function placeLabels() {
    type Entry = {
      place: LaidOutPlace;
      x: number;
      y: number;
      rank: number;
      must?: boolean;
      iconOnly?: boolean;
      optional?: boolean;
    };
    const entries: Entry[] = [];
    const pins: { place: LaidOutPlace; x: number; y: number }[] = [];
    const pointed = highlighted ?? hovered;
    const close = globe !== null && altitude() < 1.6;

    for (const place of candidates) {
      // De près, le nom du globe tomberait au milieu de ce qu'on regarde.
      if (place === globe && close) continue;
      if (!isShown(place)) continue;
      const at = toScreen(place.world!, place.normal);
      if (!at) continue;
      if (place.marker && place.slug !== focusSlug && place.slug !== pointed) {
        pins.push({ place, ...at });
        continue;
      }
      const special = place.slug === focusSlug || place.slug === pointed;
      entries.push({
        place,
        ...at,
        rank: special ? 0 : place.type === "station" ? 3 : place.normal ? 6 : 1,
        must: special || (place.type !== "station" && !place.normal),
        iconOnly:
          !special &&
          !place.private &&
          place.type === "station" &&
          !!place.parentSlug &&
          isSpacePoint(place),
      });
    }

    const ground = groundInView();
    if (ground) {
      const scale = pixelsPerRadian(ground.body, ground.center);
      for (const region of ground.regions.values()) {
        const { place } = region;
        const special = place.slug === focusSlug || place.slug === pointed;
        const visible = regionTier(region, scale) || special;
        const matching = !emphasis || emphasis.has(place.slug);
        if (region.ring) {
          const wanted =
            special && visible
              ? 0.95
              : !visible || !matching || (region.sector && scale > 900)
                ? 0
                : 0.32;
          const { material } = region.ring;
          material.opacity += (wanted - material.opacity) * 0.2;
          region.ring.visible = material.opacity > 0.02;
        }
        // Quand elle remplit l'écran, son nom est déjà dans le chemin.
        if (
          !visible ||
          (!matching && !special) ||
          (region.angle * scale > size.height * 0.42 &&
            place.slug !== highlighted)
        )
          continue;
        const at = toScreen(place.world!, place.normal);
        if (at)
          entries.push({
            place,
            ...at,
            rank: special
              ? 0
              : region.nested
                ? 4 - Math.min(0.9, (place.groundCount ?? 0) / 100)
                : 2,
            must: special || !region.nested || (place.groundCount ?? 0) > 1,
            // Un groupe d'un seul avant-poste, ou vide : son nom au survol.
            optional: !place.groundCount,
          });
      }
      // Sans région pour les annoncer (les lunes), les avant-postes se nomment
      // dès qu'on regarde leur corps.
      const direct = scale > 240;
      for (const place of ground.shown) {
        const special = place.slug === focusSlug || place.slug === pointed;
        if (!special) {
          if (place.type === "outpost" && !place.marker && !place.private) {
            if (emphasis && !emphasis.has(place.slug)) continue;
            const count = counts.get(place.slug) ?? 0;
            const named = regionOf(get(place.parentSlug))
              ? pointTier(place, scale, 110)
              : direct;
            if (!named && (count === 0 || !pointTier(place, scale, 40)))
              continue;
          } else if (!place.marker && !pointTier(place, scale, 40)) continue;
        }
        const at = toScreen(place.world!, place.normal);
        if (!at) continue;
        if (place.marker && !special) {
          pins.push({ place, ...at });
          continue;
        }
        const town = place.type === "city" || place.type === "spaceport";
        entries.push({
          place,
          ...at,
          rank: special ? 0 : town ? 1 : place.private ? 3 : 6,
          must: special || town,
          optional:
            place.type === "outpost" &&
            !place.private &&
            !counts.get(place.slug),
        });
      }
    }

    // Les marqueurs : seuls, une épingle et leur nom ; serrés, une bulle.
    let bubbleCount = 0;
    const groups = groupPoints(pins, 26);
    const bubbleBoxes: Entry[] = [];
    for (const group of groups) {
      const members = group.map((index) => pins[index]);
      if (members.length === 1) {
        entries.push({ ...members[0], rank: 5 });
        continue;
      }
      const bubble = bubbleAt(bubbleCount++);
      bubble.members = members.map((member) => member.place);
      const x = members.reduce((sum, one) => sum + one.x, 0) / members.length;
      const y = members.reduce((sum, one) => sum + one.y, 0) / members.length;
      writeBubble(bubble, x, y);
      bubbleBoxes.push({ place: members[0].place, x, y, rank: 0.5 });
    }
    for (let index = bubbleCount; index < bubbles.length; index++)
      bubbles[index].el.classList.add("hidden");

    entries.sort((a, b) => a.rank - b.rank);
    // Les bulles gardent leur place : un nom passe à côté, jamais dessous.
    const boxes: LabelBox[] = bubbleBoxes.map((box) => ({
      x: box.x,
      y: box.y,
      width: 0,
      radius: 13,
      iconOnly: true,
    }));
    let names = 0;
    for (const entry of entries) {
      const label = labelOf(entry.place);
      boxes.push({
        x: entry.x,
        y: entry.y,
        width: label.width + (label.chip.hidden ? 0 : 24),
        must: entry.must,
        iconOnly: entry.iconOnly || (!entry.must && names > MAX_NAMES),
        optional: entry.optional,
      });
      names++;
    }
    const spots = arrangeLabels(boxes, [0, size.width - inset.right]).slice(
      bubbleBoxes.length,
    );
    const next = new Set<Label>();
    entries.forEach((entry, index) => {
      const spot = spots[index];
      if (spot.side === "none") return;
      const label = labelOf(entry.place);
      next.add(label);
      const { classList, style } = label.el;
      classList.remove("hidden");
      classList.toggle("collapsed", spot.side === "icon");
      classList.toggle("flip", spot.side === "left");
      classList.toggle("focused", entry.place.slug === focusSlug);
      classList.toggle("hot", entry.place.slug === pointed);
      label.el.tabIndex = 0;
      style.transform =
        `translate(${entry.x.toFixed(1)}px, ${(spot.y - 10).toFixed(1)}px)` +
        (spot.side === "left" ? " translateX(-100%)" : "");
    });
    for (const label of shownLabels) {
      if (next.has(label)) continue;
      label.el.classList.add("hidden");
      label.el.tabIndex = -1;
    }
    shownLabels = next;

    placePlayers();
    const scaleNow = ground ? pixelsPerRadian(ground.body, ground.center) : 0;
    for (const [slug, { regions, cloud }] of grounds) {
      const here = slug === ground?.body.slug;
      if (!here)
        for (const { ring } of regions.values()) if (ring) ring.visible = false;
      // Un groupe serré se lit mieux en points fins ; de près, en gros points.
      const fine = regions.size > 0 && !(close && scaleNow > 1500);
      cloud.material.size = !here ? 6 : fine ? 6.5 : 9;
    }
    const lanesOn = focusSlug === null;
    for (const lane of lanes) {
      const material = lane.material as THREE.LineDashedMaterial;
      material.opacity += ((lanesOn ? 0.35 : 0) - material.opacity) * 0.08;
      lane.visible = material.opacity > 0.01;
    }
  }

  /** Le nombre de marqueurs, sur un disque aux couleurs de leurs collections. */
  function writeBubble(bubble: Bubble, x: number, y: number) {
    const { el, members } = bubble;
    const count = String(members.length);
    const shares = new Map<string, number>();
    for (const { marker } of members)
      shares.set(marker!.color, (shares.get(marker!.color) ?? 0) + 1);
    let from = 0;
    const slices = [...shares].map(([color, share]) => {
      const start = from;
      from += (share / members.length) * 100;
      return `${color} ${start.toFixed(1)}% ${from.toFixed(1)}%`;
    });
    const look = `conic-gradient(${slices.join(", ")})`;
    if (el.dataset.look !== look) {
      el.dataset.look = look;
      el.style.setProperty("--slices", look);
    }
    const text = el.firstElementChild as HTMLElement;
    if (text.textContent !== count) {
      text.textContent = count;
      el.setAttribute("aria-label", markersLabel(members.length));
      el.title = markersLabel(members.length);
    }
    el.classList.remove("hidden");
    el.tabIndex = 0;
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  function placePlayers() {
    for (const label of playerLabels) {
      const { player } = label;
      const show =
        focusSlug === null ||
        anchors.has(player.anchor) ||
        player.anchor === focusSlug ||
        player.anchor === get(focusSlug)?.system;
      const at = show ? toScreen(player.world, player.normal) : null;
      label.shown = at !== null;
      if (at) Object.assign(label, at);
    }
    // Deux joueurs côte à côte (une sortie minage) : le second se décale vers
    // le bas, pour que chaque nom se lise.
    const shownPlayers = playerLabels
      .filter((label) => label.shown)
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const taken: { x: number; y: number }[] = [];
    for (const label of shownPlayers) {
      let y = label.y;
      for (let tries = 0; tries < 6; tries++) {
        const other = taken.find(
          (one) => Math.abs(one.y - y) < 24 && Math.abs(one.x - label.x) < 90,
        );
        if (!other) break;
        y = other.y + 26;
      }
      label.y = y;
      taken.push({ x: label.x, y });
    }
    for (const label of playerLabels) {
      label.el.classList.toggle("hidden", !label.shown);
      label.el.classList.toggle("compact", focusSlug === null);
      label.el.tabIndex = label.shown ? 0 : -1;
      if (label.shown)
        label.el.style.transform = `translate(${(label.x - 11).toFixed(1)}px, ${(label.y - 11).toFixed(1)}px)`;
    }
  }

  // ── L'échelle : une barre d'une longueur ronde, quand on survole le sol ──
  let scaleKey = "";
  function writeScale() {
    const metres = globe?.radius;
    const height = altitude();
    if (!globe || !metres || height > 1.2) {
      if (scaleKey !== "") scaleBar.hidden = true;
      scaleKey = "";
      return;
    }
    const perPixel = metres / pixelsPerRadian(globe, controls.target);
    const target = perPixel * 110;
    const power = 10 ** Math.floor(Math.log10(target));
    const round =
      [5, 2, 1].map((n) => n * power).find((n) => n <= target) ?? power;
    const width = Math.round(round / perPixel);
    const key = `${round}:${width}`;
    if (key === scaleKey) return;
    scaleKey = key;
    scaleBar.hidden = false;
    scaleBar.style.width = `${width}px`;
    scaleBar.textContent = formatMetres(round);
  }

  // ── Taille, clics, rendu ──
  let size = { width: 1, height: 1 };
  function resize() {
    const parent = canvas.parentElement!;
    size = { width: parent.clientWidth, height: parent.clientHeight };
    renderer.setSize(size.width, size.height, false);
    camera.aspect = size.width / size.height;
    // Le panneau couvre un bord : on recentre la vue sur l'espace libre.
    camera.setViewOffset(
      size.width,
      size.height,
      inset.right / 2,
      inset.bottom / 2,
      size.width,
      size.height,
    );
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas.parentElement!);
  resize();

  const pointerOf = (event: { clientX: number; clientY: number }) => {
    const rect = canvas.getBoundingClientRect();
    return new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
  };

  /** Ce que désigne le pointeur : un lieu au sol, sa région, ou un corps. */
  function pick(
    event: { clientX: number; clientY: number },
    reach: number,
  ): string | null {
    const pointer = pointerOf(event);
    const x = (pointer.x * 0.5 + 0.5) * size.width;
    const y = (-pointer.y * 0.5 + 0.5) * size.height;
    const ground = globe && grounds.get(globe.slug);
    if (ground) {
      const scale = pixelsPerRadian(ground.body, ground.center);
      let best: string | null = null;
      let nearest = reach;
      for (const place of ground.shown) {
        // De loin, un groupe serré se choisit entier, pas un point au hasard.
        if (place.marker || !pointTier(place, scale, 60)) continue;
        if (emphasis && !emphasis.has(place.slug)) continue;
        const at = toScreen(place.world!, place.normal);
        if (!at) continue;
        const gap = Math.hypot(at.x - x, at.y - y);
        if (gap < nearest) {
          nearest = gap;
          best = place.slug;
        }
      }
      if (best) return best;
      const direction = groundUnder(pointer);
      if (direction) {
        const inFocus = focusRegion()?.place;
        const region = regionAt(
          ground,
          [direction.x, direction.y, direction.z],
          (one) =>
            regionTier(one, scale) &&
            (!emphasis || emphasis.has(one.place.slug)) &&
            // La région où l'on est déjà ne se rechoisit pas.
            !(inFocus && isUnder(inFocus, one.place.slug)),
        );
        // Le sol nu du globe qu'on parcourt ne mène nulle part : un clic à
        // côté ne fait pas perdre sa place.
        return region?.place.slug ?? null;
      }
    }
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    let body: string | null = null;
    let first = Infinity;
    for (const mesh of meshes) {
      ball.set(mesh.position, mesh.scale.x);
      if (!raycaster.ray.intersectSphere(ball, hit)) continue;
      const away = hit.distanceTo(camera.position);
      if (away < first) {
        first = away;
        body = mesh.userData.slug as string;
      }
    }
    return body;
  }

  let down: { x: number; y: number } | null = null;
  const onDown = (event: PointerEvent) => {
    // Prendre la main arrête la caméra là où elle est.
    animation = null;
    zoom = null;
    hovered = null;
    // Seul le clic gauche choisit : le droit déplace la vue.
    down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
  };
  const onUp = (event: PointerEvent) => {
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5)
      return;
    const slug = pick(event, event.pointerType === "touch" ? 22 : 12);
    if (slug && slug !== focusSlug) onSelect(slug);
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch" || event.buttons !== 0) return;
    hovered = pick(event, 12);
    canvas.style.cursor = hovered ? "pointer" : globe ? "grab" : "";
  };
  const onLeave = () => {
    hovered = null;
  };
  /** Sur un globe, la molette règle l'altitude et vise le pointeur. */
  const onWheel = (event: WheelEvent) => {
    animation = null;
    if (!globe) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1;
    // Le pincement d'un pavé tactile arrive en petits pas, avec Ctrl.
    const delta = event.deltaY * lines * (event.ctrlKey ? 8 : 1);
    const from = zoom?.altitude ?? Math.max(altitude(), MIN_ALTITUDE);
    zoomTo(
      from * Math.exp(Math.max(-240, Math.min(240, delta)) * 0.0024),
      pointerOf(event),
    );
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { capture: true, passive: false });
  // La molette sur une étiquette zoome comme sur la scène, au lieu de rien.
  const onLabelWheel = (event: WheelEvent) => {
    event.preventDefault();
    canvas.dispatchEvent(new WheelEvent("wheel", event));
  };
  labels.addEventListener("wheel", onLabelWheel, { passive: false });

  let frame = 0;
  let last = performance.now();
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const delta = Math.min(0.1, (now - last) / 1000);
    last = now;
    step(now);
    stepZoom();
    skyUniforms.uA.value.lerp(skyTarget[0], 0.03);
    skyUniforms.uB.value.lerp(skyTarget[1], 0.03);
    skyUniforms.uC.value.lerp(skyTarget[2], 0.03);
    for (const object of spinning) {
      object.rotation.y += delta * 0.6;
      // Une station garde une taille lisible, de près comme de loin.
      object.scale.setScalar(
        Math.min(1, camera.position.distanceTo(object.position) * 0.11),
      );
    }
    const height = altitude();
    if (globe) {
      // Le sol suit la main : un pixel glissé, un pixel parcouru.
      controls.rotateSpeed = Math.min(0.6, (HALF_FOV_TAN / Math.PI) * height);
      controls.zoomSpeed = Math.max(0.01, height / (1 + height));
    } else {
      controls.rotateSpeed = 0.6;
      controls.zoomSpeed = 1;
    }
    if (!animation) controls.update();
    const distance = camera.position.distanceTo(controls.target);
    camera.near = globe
      ? Math.max(1e-4, globe.r * Math.min(height, 1) * 0.2)
      : Math.max(0.0008, distance * 0.01);
    camera.far = Math.max(distance * 40, 3000);
    camera.updateProjectionMatrix();
    for (const [slug, { closeUp, biome }] of closeUps) {
      const here = slug === globe?.slug;
      const wanted = here
        ? 1 - THREE.MathUtils.smoothstep(height, 0.25, 1.4)
        : 0;
      closeUp.value = wanted;
      biome.value = here ? biomeIndex : -1;
    }
    sky.position.copy(camera.position);
    sky.scale.setScalar((camera.far * 0.8) / 6000);
    renderer.render(scene, camera);
    placeLabels();
    writeScale();
  };
  frame = requestAnimationFrame(loop);

  return {
    focus,
    setCounts(next) {
      counts = next;
      labelBySlug.forEach(writeCount);
    },
    setHidden(next) {
      hidden = next;
      repaint();
    },
    setEmphasis(biome, slugs) {
      biomeIndex = biome ? BIOMES.indexOf(biome) : -1;
      emphasis = biome ? slugs : null;
      repaint();
    },
    highlight(slug) {
      highlighted = slug;
    },
    zoomBy(factor) {
      if (globe) {
        zoomTo((zoom?.altitude ?? altitude()) * factor, null);
        return;
      }
      const offset = camera.position.clone().sub(controls.target);
      const distance = Math.max(
        controls.minDistance,
        Math.min(controls.maxDistance, offset.length() * factor),
      );
      flyTo(controls.target.clone(), distance, offset.normalize());
    },
    recenter() {
      focus(focusSlug);
    },
    setPlayers,
    setInset(right, bottom) {
      inset = { right, bottom };
      resize();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel, { capture: true });
      labels.removeEventListener("wheel", onLabelWheel);
      labelBySlug.forEach((label) => label.el.remove());
      bubbles.forEach((bubble) => bubble.el.remove());
      playerLabels.forEach((label) => label.el.remove());
      scaleBar.hidden = true;
      disposables.forEach((thing) => thing.dispose());
    },
  };
}
