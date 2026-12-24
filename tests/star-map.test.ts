import { describe, expect, it } from "vitest";
import { arrangeLabels, groupPoints } from "@/app/starmap/scene-labels";
import { biomeAt, biomeOfColor } from "@/lib/star-map-biomes";
import {
  angleBetween,
  bodyOf,
  geoOfNormal,
  layoutStarMap,
  nearbyPlaces,
  type StarMapPlace,
} from "@/lib/star-map-layout";

const RADIUS = 1_000_000;

/** Un point au sol de Nyx I, à cette latitude et longitude. */
function ground(lat: number, lon: number): StarMapPlace["at"] {
  const [a, o] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  return {
    body: "nyx-i",
    x: RADIUS * Math.cos(a) * Math.cos(o),
    y: RADIUS * Math.cos(a) * Math.sin(o),
    z: RADIUS * Math.sin(a),
  };
}

function nyx(extra: StarMapPlace[]) {
  return layoutStarMap([
    { slug: "nyx", name: "Nyx", type: "star" },
    {
      slug: "nyx-i",
      name: "Nyx I",
      type: "planet",
      parentSlug: "nyx",
      radius: RADIUS,
      at: { x: 2e10, y: 0, z: 0 },
    },
    ...extra,
  ]);
}

const sector: StarMapPlace[] = [
  { slug: "claim", name: "Claim", type: "region", parentSlug: "nyx-i" },
  { slug: "rock", name: "Rock", type: "region", parentSlug: "claim" },
  { slug: "empty", name: "Empty", type: "region", parentSlug: "claim" },
  ...(
    [
      ["a", 10, 20],
      ["b", 10, 22],
      ["c", 12, 21],
    ] as const
  ).map(([slug, lat, lon]) => ({
    slug,
    name: slug,
    type: "outpost" as const,
    parentSlug: "rock",
    at: ground(lat, lon),
  })),
  {
    slug: "far",
    name: "far",
    type: "outpost",
    parentSlug: "nyx-i",
    at: ground(-60, -120),
  },
];

describe("régions de la Star Map", () => {
  const places = nyx(sector);

  it("place un groupe sans position au milieu de ses avant-postes", () => {
    const rock = places.get("rock")!;
    expect(rock.derived).toBe(true);
    const { lat, lon } = geoOfNormal(rock.normal!);
    expect(lat).toBeCloseTo(10.7, 0);
    expect(lon).toBeCloseTo(21, 0);
    for (const slug of ["a", "b", "c"])
      expect(
        angleBetween(rock.normal!, places.get(slug)!.normal!),
      ).toBeLessThanOrEqual(rock.extent! + 1e-9);
  });

  it("compte les avant-postes à toute profondeur, sans les autres", () => {
    expect(places.get("rock")!.groundCount).toBe(3);
    expect(places.get("claim")!.groundCount).toBe(3);
    expect(places.get("nyx-i")!.groundCount).toBeUndefined();
  });

  it("laisse sans position un groupe vide", () => {
    expect(places.get("empty")!.world).toBeNull();
  });

  it("garde la position d'une région qui en a une", () => {
    const own = nyx(
      sector.map((place) =>
        place.slug === "rock" ? { ...place, at: ground(15, 25) } : place,
      ),
    ).get("rock")!;
    expect(own.derived).toBeUndefined();
    expect(geoOfNormal(own.normal!).lat).toBeCloseTo(15, 3);
  });

  it("retrouve le corps d'un lieu et ses voisins, du plus proche au plus loin", () => {
    const a = places.get("a")!;
    expect(bodyOf(places, a)?.slug).toBe("nyx-i");
    const near = nearbyPlaces(places, a, { limit: 5 });
    expect(near.map((one) => one.place.slug)).toEqual(["b", "c", "far"]);
    // Deux degrés de longitude vers l'est, à 10° de latitude.
    expect(near[0].distance).toBeCloseTo(34_376, -2);
    expect(near[0].heading).toBeGreaterThan(85);
    expect(near[0].heading).toBeLessThan(95);
    expect(nearbyPlaces(places, a, { limit: 5, within: 0.2 })).toHaveLength(2);
  });
});

describe("climats", () => {
  it.each([
    ["ocean", 25, 75, 130],
    ["humid", 45, 130, 90],
    ["temperate", 120, 150, 80],
    ["arid", 200, 110, 50],
    ["highland", 225, 228, 230],
  ] as const)("%s", (biome, r, g, b) => {
    expect(biomeOfColor(r, g, b)).toBe(biome);
    // Une ombre du relief assombrit la teinte sans la changer.
    expect(biomeOfColor(r / 2, g / 2, b / 2)).toBe(biome);
  });

  it("lit la carte au bon endroit, et suit la majorité des pixels", () => {
    const [width, height] = [36, 18];
    const data = new Uint8Array(width * height * 4);
    for (let index = 0; index < width * height; index++) {
      const arid = index % width >= width / 2;
      data.set(arid ? [200, 110, 50, 255] : [25, 75, 130, 255], index * 4);
    }
    // Un pixel blanc isolé au milieu de l'aride.
    data.set([230, 230, 230, 255], (9 * width + 27) * 4);
    const map = { width, height, data };
    expect(biomeAt(map, { lat: 0, lon: -90 })).toBe("ocean");
    expect(biomeAt(map, { lat: 0, lon: 45 })).toBe("arid");
    expect(biomeAt(map, { lat: -5, lon: 95 })).toBe("arid");
    expect(biomeAt(map, { lat: 90, lon: 160 })).toBe("arid");
  });
});

describe("noms sur la carte", () => {
  const box = (x: number, y: number, more = {}) => ({
    x,
    y,
    width: 100,
    ...more,
  });
  const sides = (...args: Parameters<typeof arrangeLabels>) =>
    arrangeLabels(...args).map((spot) => spot.side);

  it("passe à gauche, puis se réduit au repère", () => {
    expect(sides([box(200, 50), box(184, 55), box(190, 52)])).toEqual([
      "right",
      "left",
      "icon",
    ]);
  });

  it("descend un nom qui doit s'écrire, retire un nom facultatif", () => {
    const [, , must] = arrangeLabels([
      box(200, 50),
      box(195, 52),
      box(198, 51, { must: true }),
    ]);
    expect(must.side).toBe("right");
    expect(must.y).toBeGreaterThan(60);
    expect(
      sides([box(200, 50), box(195, 52), box(198, 51, { optional: true })])[2],
    ).toBe("none");
  });

  it("ne dépasse pas du bord quand l'autre côté est libre", () => {
    expect(sides([box(350, 50)], [0, 390])).toEqual(["left"]);
    // Ni à gauche ni à droite : autant garder la droite.
    expect(sides([box(50, 50)], [0, 90])).toEqual(["right"]);
  });

  it("réunit les points trop proches", () => {
    expect(
      groupPoints(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 10, y: 5 },
        ],
        26,
      ),
    ).toEqual([[0, 2], [1]]);
  });
});
