"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { pushQuery, replaceQuery } from "@/lib/list-url";
import { formatDistance, formatLatLon } from "@/lib/planet-map-geometry";
import type { Biome } from "@/lib/star-map-biomes";
import {
  BODY_TYPES,
  PRIVATE_MARKER_COLOR,
  STAR_MAP_SYSTEMS,
  SYSTEM_LOOK,
  bodyOf,
  geoOfNormal,
  isStarMapSystem,
  layoutStarMap,
  locatePoint,
  nearbyPlaces,
  type LaidOutPlace,
  type StarMapPlace,
  type StarMapPlayer,
  type StarMapSurface,
} from "@/lib/star-map-layout";
import type { StarMapInventory, StarMapLot } from "@/lib/star-map";
import { displayUnit, lotGroupKey, toDisplayQty } from "@/lib/units";
import { roundQty } from "@/lib/utils";
import type { MyPositionSharing, PlayerInGame } from "@/types/player-positions";
import {
  BiomeSection,
  NearbySection,
  useBiomeCounts,
  useBiomes,
} from "./explore";
import { LayersMenu, type MapLayer } from "./layers";
import { PlaceMarker } from "./place-marker";
import type { StarMapScene } from "./scene";
import { StarMapSearch, isTyping } from "./search";
import {
  MyPositionDialog,
  PlayerCard,
  PlayersSection,
  isStale,
  playerKind,
  usePlaceOf,
  usePlayers,
} from "./players";
import "./star-map.css";

/** L'ordre des groupes dans « Contient ». */
const GROUP_ORDER = [
  "planet",
  "moon",
  "city",
  "spaceport",
  "station",
  "region",
  "outpost",
  "district",
  "building",
  "shop",
  "marker",
];

/** Au-delà, un groupe se replie derrière « Afficher les N autres ». */
const GROUP_PREVIEW = 8;

/** Les voisins listés autour d'un lieu au sol, et jusqu'où, en radians. */
const NEARBY = { limit: 6, within: 0.6 };

/** Le plus loin d'une région où ses marqueurs comptent encore, en radians. */
const REGION_MARGIN = 0.004;

/** Objets par page dans « Vos objets ici ». */
const LOTS_PER_PAGE = 20;

/**
 * Les lots d'un même objet sous le lieu regardé : même nom, à la casse près,
 * et même unité affichée (les cSCU d'une raffinerie comptent en SCU).
 */
type LotGroup = {
  key: string;
  name: string;
  unit?: string;
  total: number;
  /** La meilleure qualité ; absente pour l'équipement. */
  best?: number;
  /** Chaque lot, avec sa quantité dans l'unité de la ligne. */
  lots: { lot: StarMapLot; place: LaidOutPlace; quantity: number }[];
};

/** Ce que l'infobulle d'un trait dit du lot, et où la poser à l'écran. */
type LotTip = { x: number; y: number; text: string };

/** Précédent, la page, suivant. Rien quand tout tient sur une page. */
function Pager({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  const t = useTranslations("StarMap");
  if (pages <= 1) return null;
  const button =
    "rounded-md border border-nexus-accent/30 px-2 py-0.5 hover:bg-nexus-accent/15 disabled:opacity-35 disabled:hover:bg-transparent";
  return (
    <nav
      aria-label={t("pager.label")}
      className="mt-2 flex items-center justify-between gap-2 text-xs"
    >
      <button
        type="button"
        className={button}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      >
        {t("pager.previous")}
      </button>
      <span className="font-mono text-[11.5px] text-nexus-muted tabular-nums">
        {t("pager.page", { page: page + 1, pages })}
      </span>
      <button
        type="button"
        className={button}
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      >
        {t("pager.next")}
      </button>
    </nav>
  );
}

function Chip({ count }: { count: number }) {
  return (
    <span className="rounded-full bg-[#ffc76a] px-1.5 font-mono text-[10.5px] font-semibold text-[#2a1a00] tabular-nums">
      {count}
    </span>
  );
}

/** Une ligne de « Contient » ; la survoler désigne le lieu sur la carte. */
function ChildRow({
  place,
  lots,
  meta,
  onSelect,
  onPreview,
}: {
  place: LaidOutPlace;
  lots: number;
  /** Combien il contient, à droite. */
  meta: string | null;
  onSelect: (slug: string) => void;
  onPreview: (slug: string | null) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(place.slug)}
      onPointerEnter={() => onPreview(place.slug)}
      onPointerLeave={() => onPreview(null)}
      onFocus={() => onPreview(place.slug)}
      onBlur={() => onPreview(null)}
      className="-mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] hover:bg-nexus-accent/10"
    >
      <PlaceMarker place={place} />
      <span className="min-w-0 flex-1 truncate">{place.name}</span>
      {lots > 0 && <Chip count={lots} />}
      {meta && (
        <span className="font-mono text-[11.5px] text-nexus-muted">{meta}</span>
      )}
    </button>
  );
}

export function StarMap({
  places: input,
  inventory,
  initialPlace,
  players: initialPlayers,
  sharing: initialSharing,
  planetMaps,
}: {
  places: StarMapPlace[];
  /** `null` : personne n'est connecté. */
  inventory: StarMapInventory | null;
  initialPlace?: string;
  /** Les joueurs en jeu que je vois ; `null` : personne n'est connecté. */
  players: PlayerInGame[] | null;
  sharing: MyPositionSharing | null;
  /** La texture de chaque corps qui a une carte de surface, par slug. */
  planetMaps: Record<string, StarMapSurface>;
}) {
  const t = useTranslations("StarMap");
  const tPlaces = useTranslations("Places");
  const tMarkers = useTranslations("Markers");
  const tPlayers = useTranslations("StarMap.players");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const playersNow = useNow({ updateInterval: 10_000 });
  const placeOf = usePlaceOf();
  const { players: allPlayers, refresh: refreshPlayers } =
    usePlayers(initialPlayers);
  const [sharing, setSharing] = useState(initialSharing);
  const [positionOpen, setPositionOpen] = useState(false);
  const [showPlayers, setShowPlayers] = useState(true);
  // Les amis (`friends`) ou une organisation, masqués d'un clic.
  const [hiddenGroups, setHiddenGroups] = useState<Set<string>>(new Set());
  const [playerId, setPlayerId] = useState<string | null>(null);
  // Ses marqueurs, par collection : chacune se masque d'un clic.
  const markerCollections = useMemo(() => {
    const found = new Map<
      string,
      { key: string; name?: string; color: string; count: number }
    >();
    for (const place of input) {
      if (!place.marker) continue;
      const { collectionKey: key, collection: name, color } = place.marker;
      const entry = found.get(key) ?? { key, name, color, count: 0 };
      entry.count += 1;
      found.set(key, entry);
    }
    return [...found.values()].sort(
      (a, b) =>
        Number(a.key === "none") - Number(b.key === "none") ||
        (a.name ?? "").localeCompare(b.name ?? ""),
    );
  }, [input]);
  const [hiddenCollections, setHiddenCollections] = useState<Set<string>>(
    new Set(),
  );
  const hasPrivate = useMemo(
    () => input.some((place) => place.private),
    [input],
  );
  const [showPrivate, setShowPrivate] = useState(true);
  const [showMarkers, setShowMarkers] = useState(true);
  const [outposts, setOutposts] = useState(true);
  const places = useMemo(() => layoutStarMap(input), [input]);
  // Ce que les calques masquent. La carte ne se refait pas : masquer une
  // collection laisse la vue où elle est.
  const hidden = useMemo(() => {
    const slugs = new Set<string>();
    for (const place of input) {
      const off = place.marker
        ? !showMarkers || hiddenCollections.has(place.marker.collectionKey)
        : place.private
          ? !showPrivate
          : place.type === "outpost" && !outposts;
      if (off) slugs.add(place.slug);
    }
    return slugs;
  }, [input, outposts, showMarkers, showPrivate, hiddenCollections]);
  const [focus, setFocus] = useState<string | null>(
    initialPlace && places.has(initialPlace) ? initialPlace : null,
  );
  const [biomeChoice, setBiomeChoice] = useState<{
    body: string;
    biome: Biome;
  } | null>(null);
  // Sur mobile, le panneau se replie pour laisser la carte.
  const [folded, setFolded] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // La page de « Vos objets ici », pour le lieu regardé : en changer revient
  // à la première.
  const [lotPage, setLotPage] = useState({ slug: initialPlace, page: 0 });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const scaleBar = useRef<HTMLDivElement>(null);
  const scene = useRef<StarMapScene | null>(null);

  // Aller quelque part est une étape de l'historique : « retour » ramène au
  // lieu d'avant au lieu de quitter la carte.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) pushQuery({ place: focus });
    else replaceQuery({ place: focus });
    opened.current = true;
  }, [focus]);
  useEffect(() => {
    const onPop = () => {
      const slug = new URLSearchParams(window.location.search).get("place");
      setPlayerId(null);
      setFocus(slug && places.has(slug) ? slug : null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [places]);

  const get = useCallback(
    (slug?: string) => (slug ? places.get(slug) : undefined),
    [places],
  );
  const typeLabel = useCallback(
    (place: LaidOutPlace) => {
      if (place.marker)
        return t("markerType", {
          kind: tMarkers(`kinds.${place.marker.kind}`),
        });
      if (place.type === "region" && place.children.length > 0) {
        // Un secteur contient des groupes, un groupe ses avant-postes.
        if (place.children.some((slug) => places.get(slug)?.type === "region"))
          return t("sector");
        if (places.get(place.parentSlug ?? "")?.type === "region")
          return t("cluster");
      }
      return tPlaces(`types.${place.type}`);
    },
    [places, t, tMarkers, tPlaces],
  );
  const markersLabel = useCallback(
    (count: number) => t("markersCount", { count }),
    [t],
  );
  const formatMetres = useCallback(
    (metres: number) => formatDistance(metres, locale),
    [locale],
  );

  // Les lots sous chaque lieu, ancêtres compris : ce que disent les pastilles.
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    if (!inventory) return result;
    for (const [slug, lots] of Object.entries(inventory.byPlace)) {
      let current = places.get(slug);
      for (let depth = 0; current && depth < 12; depth++) {
        result.set(current.slug, (result.get(current.slug) ?? 0) + lots.length);
        current = current.parentSlug
          ? places.get(current.parentSlug)
          : undefined;
      }
    }
    return result;
  }, [inventory, places]);

  /** Les lots rangés hors des trois systèmes, ou dans un lieu à soi. */
  const offMap = useMemo(() => {
    if (!inventory) return 0;
    let count = inventory.elsewhere;
    for (const [slug, lots] of Object.entries(inventory.byPlace)) {
      if (!places.has(slug)) count += lots.length;
    }
    return count;
  }, [inventory, places]);

  const select = useCallback((slug: string | null) => {
    setPlayerId(null);
    setFocus(slug);
  }, []);

  // Les groupes de joueurs qu'on peut masquer : les amis, puis chaque
  // organisation par laquelle on en voit.
  const playerGroups = useMemo(() => {
    const groups = new Map<string, string>();
    for (const player of allPlayers ?? []) {
      if (player.friend) groups.set("friends", tPlayers("friends"));
      for (const org of player.orgs) groups.set(org.id, org.tag ?? org.name);
    }
    return [...groups].map(([key, label]) => ({ key, label }));
  }, [allPlayers, tPlayers]);

  // Ceux qu'on montre : moi toujours, les autres tant qu'un de leurs groupes
  // est affiché.
  const shownPlayers = useMemo(() => {
    if (!showPlayers || !allPlayers) return [];
    return allPlayers.filter(
      (player) =>
        player.me ||
        (player.friend && !hiddenGroups.has("friends")) ||
        player.orgs.some((org) => !hiddenGroups.has(org.id)),
    );
  }, [allPlayers, showPlayers, hiddenGroups]);
  const me = allPlayers?.find((player) => player.me);
  const followed = playerId
    ? shownPlayers.find((player) => player.userId === playerId)
    : undefined;

  // Les joueurs placés dans la scène : seulement dans les trois systèmes.
  const scenePlayers = useMemo(() => {
    const result: StarMapPlayer[] = [];
    for (const player of shownPlayers) {
      if (!isStarMapSystem(player.systemSlug)) continue;
      const { body, x, y, z } = player.position;
      const at: NonNullable<StarMapPlace["at"]> = { x, y, z };
      if (body) at.body = body;
      const found = locatePoint(places, player.systemSlug, at);
      if (!found) continue;
      const scenePlayer: StarMapPlayer = {
        id: player.userId,
        name: player.me ? tPlayers("you") : player.name,
        label: `${player.name}, ${placeOf(player)}`,
        avatar: player.avatar,
        kind: playerKind(player),
        stale: isStale(player, playersNow.getTime()),
        world: found.world,
        anchor: player.bodySlug ?? player.systemSlug,
      };
      if (found.normal) scenePlayer.normal = found.normal;
      result.push(scenePlayer);
    }
    return result;
  }, [shownPlayers, places, playersNow, tPlayers, placeOf]);

  const followPlayer = useCallback(
    (id: string) => {
      const player = allPlayers?.find((one) => one.userId === id);
      if (!player) return;
      setPlayerId(id);
      const anchor = player.bodySlug ?? player.systemSlug;
      setFocus(places.has(anchor) ? anchor : null);
    },
    [allPlayers, places],
  );
  const followRef = useRef(followPlayer);
  useEffect(() => {
    followRef.current = followPlayer;
  }, [followPlayer]);
  const onPlayer = useCallback((id: string) => followRef.current(id), []);

  // La scène, chargée à la demande avec Three.js.
  useEffect(() => {
    let disposed = false;
    import("./scene")
      .then(({ createStarMap }) => {
        if (disposed || !canvas.current || !labels.current) return;
        if (!scaleBar.current) return;
        scene.current = createStarMap({
          canvas: canvas.current,
          labels: labels.current,
          scaleBar: scaleBar.current,
          formatMetres,
          places,
          typeLabel,
          markersLabel,
          onSelect: select,
          onPlayer,
          textures: planetMaps,
        });
        setReady(true);
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      scene.current?.dispose();
      scene.current = null;
      setReady(false);
    };
  }, [
    places,
    typeLabel,
    markersLabel,
    formatMetres,
    select,
    onPlayer,
    planetMaps,
  ]);

  useEffect(() => {
    if (ready) scene.current?.setPlayers(scenePlayers, playerId);
  }, [scenePlayers, playerId, ready]);

  const first = useRef(true);
  useEffect(() => {
    if (!ready) return;
    scene.current?.focus(focus, first.current);
    first.current = false;
  }, [focus, ready]);

  useEffect(() => {
    if (ready) scene.current?.setCounts(counts);
  }, [counts, ready]);

  useEffect(() => {
    if (ready) scene.current?.setHidden(hidden);
  }, [hidden, ready]);

  const highlight = useCallback((slug: string | null) => {
    scene.current?.highlight(slug);
  }, []);
  // Un autre lieu : le panneau se lit depuis le haut, et ce qu'on désignait a
  // pu en disparaître.
  const panelBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    highlight(null);
    panelBody.current?.scrollTo(0, 0);
  }, [focus, highlight]);

  // Le panneau couvre la droite (le bas sur mobile) : la vue se recentre.
  useEffect(() => {
    if (!ready || !panel.current) return;
    const element = panel.current;
    const update = () => {
      const wide = window.matchMedia("(min-width: 768px)").matches;
      const box = element.getBoundingClientRect();
      scene.current?.setInset(
        wide ? box.width + 16 : 0,
        wide ? 0 : box.height * 0.6,
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [ready]);

  const current = focus ? places.get(focus) : undefined;
  const body =
    current &&
    (BODY_TYPES.has(current.type) ? current : bodyOf(places, current));

  // Les climats du corps regardé, quand sa carte est peinte par climat.
  const biomes = useBiomes(places, body?.slug, planetMaps);
  const biome =
    biomes && biomeChoice?.body === body?.slug ? biomeChoice!.biome : null;
  const biomeCounts = useBiomeCounts(
    places,
    biomes,
    current && (current === body || current.type === "region")
      ? current
      : undefined,
  );
  /** Les avant-postes du climat choisi, et combien chaque région en contient. */
  const matching = useMemo(() => {
    if (!biome || !biomes) return null;
    const found = new Map<string, number>();
    for (const [slug, one] of biomes) {
      if (one !== biome) continue;
      let place = places.get(slug);
      if (place?.marker) continue;
      for (let depth = 0; place && depth < 12; depth++) {
        found.set(place.slug, (found.get(place.slug) ?? 0) + 1);
        place = places.get(place.parentSlug ?? "");
      }
    }
    return found;
  }, [biome, biomes, places]);
  useEffect(() => {
    if (ready)
      scene.current?.setEmphasis(
        biome,
        matching ? new Set(matching.keys()) : null,
      );
  }, [biome, matching, ready]);

  const trail = useMemo(() => {
    const chain: LaidOutPlace[] = [];
    let place = current;
    while (place && chain.length < 12) {
      chain.unshift(place);
      place = get(place.parentSlug);
    }
    return chain;
  }, [current, get]);

  /** Les avant-postes sous un lieu, ceux du climat choisi s'il y en a un. */
  const outpostsIn = useCallback(
    (place: LaidOutPlace) =>
      matching ? (matching.get(place.slug) ?? 0) : (place.groundCount ?? 0),
    [matching],
  );
  // Ce que contient un lieu, dans l'ordre où le panneau le liste : là où l'on
  // a des objets, puis les plus gros groupes, puis par nom.
  const childrenOf = useCallback(
    (place: LaidOutPlace | undefined) =>
      (place
        ? place.children
        : STAR_MAP_SYSTEMS.filter((slug) => places.has(slug))
      )
        .map((slug) => places.get(slug)!)
        .filter(
          (child) =>
            !hidden.has(child.slug) &&
            // Un climat choisi ne garde que ses avant-postes et leurs régions.
            !(
              matching &&
              child.normal &&
              !child.marker &&
              !matching.has(child.slug)
            ),
        )
        .sort(
          (a, b) =>
            (counts.get(b.slug) ?? 0) - (counts.get(a.slug) ?? 0) ||
            outpostsIn(b) - outpostsIn(a) ||
            a.name.localeCompare(b.name, undefined, { numeric: true }),
        ),
    [counts, hidden, matching, outpostsIn, places],
  );
  const children = childrenOf(current);

  // Les voisins de liste, pour parcourir un secteur sans repasser par lui.
  const siblings = useMemo(() => {
    if (!current?.parentSlug) return [];
    const kind = current.marker ? "marker" : current.type;
    return childrenOf(places.get(current.parentSlug ?? "")).filter(
      (place) => (place.marker ? "marker" : place.type) === kind,
    );
  }, [childrenOf, current, places]);
  const rank = siblings.findIndex((place) => place === current);
  const sibling = useCallback(
    (offset: number) =>
      rank < 0 || siblings.length < 2
        ? undefined
        : siblings[(rank + offset + siblings.length) % siblings.length],
    [rank, siblings],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey) return;
      // Une fenêtre ou un menu ouvert garde ses propres touches.
      if (event.defaultPrevented || event.altKey) return;
      if (event.key === "Escape") {
        if (playerId) setPlayerId(null);
        else if (current)
          setFocus(
            current.parentSlug && places.has(current.parentSlug)
              ? current.parentSlug
              : null,
          );
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const next = sibling(event.key === "ArrowLeft" ? -1 : 1);
        if (next) select(next.slug);
      } else if (event.key === "+" || event.key === "-") {
        scene.current?.zoomBy(event.key === "+" ? 0.6 : 1 / 0.6);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, places, playerId, select, sibling]);

  // Autour d'un lieu au sol : ses voisins. Dans une région : ses marqueurs,
  // que rien d'autre n'y rattache.
  const nearby = useMemo(() => {
    if (!current?.normal) return [];
    const isRegion = current.type === "region";
    return nearbyPlaces(places, current, {
      limit: isRegion ? 20 : NEARBY.limit,
      within: isRegion ? (current.extent ?? 0) + REGION_MARGIN : NEARBY.within,
      admit: (place) =>
        !hidden.has(place.slug) && (!isRegion || Boolean(place.marker)),
    });
  }, [current, hidden, places]);

  // Les lots du sous-arbre, lieu par lieu.
  const lots = useMemo(() => {
    if (!inventory) return [] as [LaidOutPlace, StarMapLot[]][];
    const found: [LaidOutPlace, StarMapLot[]][] = [];
    const walk = (place: LaidOutPlace) => {
      const here = inventory.byPlace[place.slug];
      if (here) found.push([place, here]);
      place.children.forEach((slug) => {
        const child = places.get(slug);
        if (child) walk(child);
      });
    };
    if (current) walk(current);
    else
      STAR_MAP_SYSTEMS.forEach(
        (slug) => places.has(slug) && walk(places.get(slug)!),
      );
    return found;
  }, [current, inventory, places]);
  const lotCount = lots.reduce((sum, [, list]) => sum + list.length, 0);
  // Un objet par ligne : les ressources (qui ont une qualité) d'abord, de la
  // meilleure à la moins bonne, puis l'équipement par nom.
  // L'épaisseur d'un trait se mesure au plus gros lot de ressource.
  const { rows, biggestLot } = useMemo(() => {
    const byKey = new Map<string, LotGroup>();
    let biggest = 0;
    for (const [place, list] of lots) {
      for (const lot of list) {
        const key = lotGroupKey(lot.name, lot.unit);
        let group = byKey.get(key);
        if (!group) {
          const { unit } = displayUnit(lot.unit);
          group = { key, name: lot.name, unit, total: 0, lots: [] };
          byKey.set(key, group);
        }
        const quantity = toDisplayQty(lot.quantity, lot.unit);
        group.total = roundQty(group.total + quantity);
        group.lots.push({ lot, place, quantity });
        if (lot.quality !== undefined) biggest = Math.max(biggest, quantity);
        if (lot.quality !== undefined)
          group.best = Math.max(group.best ?? 0, lot.quality);
      }
    }
    const sorted = [...byKey.values()].sort((a, b) =>
      a.best !== undefined && b.best !== undefined
        ? b.best - a.best
        : a.best !== undefined
          ? -1
          : b.best !== undefined
            ? 1
            : a.name.localeCompare(b.name),
    );
    return { rows: sorted, biggestLot: biggest || 1 };
  }, [lots]);
  /** Un lot dans l'unité de sa ligne : « 0,5 SCU » pour 50 cSCU. */
  const lotQuantity = (quantity: number, unit?: string) =>
    `${format.number(quantity)}${unit ? ` ${unit}` : ""}`;
  const [tip, setTip] = useState<LotTip | null>(null);
  const showTip = (
    element: HTMLElement,
    group: LotGroup,
    { lot, place, quantity }: LotGroup["lots"][number],
  ) => {
    const rect = element.getBoundingClientRect();
    const parts = [
      lotQuantity(quantity, group.unit),
      t("quality", { quality: lot.quality ?? 0 }),
    ];
    if (lots.length > 1) parts.push(place.name);
    setTip({
      x: rect.left + rect.width / 2,
      y: rect.top,
      text: parts.join(" · "),
    });
  };
  const pages = Math.ceil(rows.length / LOTS_PER_PAGE);
  const page =
    lotPage.slug === current?.slug
      ? Math.max(0, Math.min(lotPage.page, pages - 1))
      : 0;
  const pageRows = rows.slice(page * LOTS_PER_PAGE, (page + 1) * LOTS_PER_PAGE);
  const setPage = (next: number) =>
    setLotPage({ slug: current?.slug, page: next });

  const facts: [string, string][] = [];
  if (current && isStarMapSystem(current.slug)) {
    let stations = 0;
    const walk = (place: LaidOutPlace) => {
      if (place.type === "station") stations++;
      place.children.forEach(
        (slug) => places.has(slug) && walk(places.get(slug)!),
      );
    };
    walk(current);
    facts.push([
      String(
        current.children.filter((slug) => get(slug)?.type === "planet").length,
      ),
      t("factPlanets"),
    ]);
    facts.push([String(stations), t("factStations")]);
  }
  if (current?.radius && BODY_TYPES.has(current.type)) {
    facts.push([
      `${format.number(Math.round(current.radius / 1000))} km`,
      t("factRadius"),
    ]);
  }
  if (current?.type === "planet") {
    facts.push([
      String(
        current.children.filter((slug) => get(slug)?.type === "moon").length,
      ),
      t("factMoons"),
    ]);
  }

  if (current?.groundCount) {
    facts.push([
      format.number(current.groundCount),
      t("factOutposts", { count: current.groundCount }),
    ]);
  }
  const geo = current?.normal ? geoOfNormal(current.normal) : null;
  if (current && geo && current.type !== "region") {
    facts.push([formatLatLon(geo, locale), t("factPosition")]);
    const here = biomes?.get(current.slug);
    if (here) facts.push([t(`biomes.${here}`), t("factBiome")]);
  }
  // La carte de surface, ouverte là où l'on est.
  const surfaceHref =
    body && planetMaps[body.slug]
      ? `/lieux/${body.slug}?onglet=carte` +
        (geo
          ? `&lat=${geo.lat.toFixed(3)}&lon=${geo.lon.toFixed(3)}&z=${current?.type === "region" ? 4 : 6}`
          : "")
      : null;

  const parent = get(current?.parentSlug);
  const systemColor = current?.system
    ? SYSTEM_LOOK[current.system].color
    : "#9ed0ff";

  const toggled = (set: ReadonlySet<string>, key: string) => {
    const next = new Set(set);
    if (!next.delete(key)) next.add(key);
    return next;
  };
  const layers: MapLayer[] = [
    {
      key: "outposts",
      label: t("showOutposts"),
      color: "#c9e4ff",
      shown: outposts,
      onToggle: setOutposts,
    },
  ];
  if (hasPrivate)
    layers.push({
      key: "private",
      label: t("showPrivate"),
      color: PRIVATE_MARKER_COLOR,
      shown: showPrivate,
      onToggle: setShowPrivate,
    });
  if (markerCollections.length > 0)
    layers.push({
      key: "markers",
      label: t("markers"),
      color: "#7ff0d0",
      shown: showMarkers,
      onToggle: setShowMarkers,
      groups: markerCollections.map((collection) => ({
        key: collection.key,
        label: collection.name ?? tMarkers("none"),
        color: collection.color,
        shown: !hiddenCollections.has(collection.key),
        onToggle: () =>
          setHiddenCollections(toggled(hiddenCollections, collection.key)),
      })),
    });
  if (allPlayers)
    layers.push({
      key: "players",
      label: t("players.toggle"),
      color: "#ff9f7a",
      shown: showPlayers,
      onToggle: (shown) => {
        setShowPlayers(shown);
        if (!shown) setPlayerId(null);
      },
      groups: playerGroups.map((group) => ({
        key: group.key,
        label: group.label,
        shown: !hiddenGroups.has(group.key),
        onToggle: () => setHiddenGroups(toggled(hiddenGroups, group.key)),
      })),
    });
  const mapButton =
    "grid size-9 place-items-center text-lg hover:bg-nexus-accent/15";

  return (
    <div className="star-map-root relative h-[calc(100dvh-4rem-1px)] min-h-[520px] overflow-hidden overscroll-none bg-nexus-shade-2 text-nexus-fg">
      <canvas
        ref={canvas}
        className="absolute inset-0 block size-full touch-none"
        aria-label={t("canvasLabel")}
      />
      <div
        ref={labels}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />

      {!ready && (
        <div className="absolute inset-0 grid place-items-center text-sm text-nexus-muted">
          {failed ? t("failed") : t("loading")}
        </div>
      )}

      {/* En-tête : chercher, où l'on est, les systèmes, les calques */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 md:right-auto md:w-[25rem]">
        <div className="pointer-events-auto grid gap-2 rounded-xl border border-nexus-accent/20 bg-nexus-bg/80 px-3 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <h1 className="shrink-0 text-[15px] font-semibold tracking-wide">
              {t("title")}
            </h1>
            <div className="min-w-0 flex-1">
              <StarMapSearch
                places={places}
                onPick={select}
                onPreview={highlight}
              />
            </div>
          </div>
          <nav
            aria-label={t("trail")}
            className="-mx-1.5 flex flex-wrap items-center text-[13px] text-nexus-muted"
          >
            <button
              type="button"
              onClick={() => select(null)}
              aria-current={!current || undefined}
              className="rounded px-1.5 py-0.5 hover:bg-nexus-accent/10 hover:text-nexus-fg aria-[current]:font-semibold aria-[current]:text-nexus-fg"
            >
              {t("verse")}
            </button>
            {trail.map((place, index) => (
              <span key={place.slug} className="flex items-center">
                <span aria-hidden className="text-[11px] text-nexus-tint-50">
                  ›
                </span>
                <button
                  type="button"
                  onClick={() => select(place.slug)}
                  aria-current={index === trail.length - 1 || undefined}
                  className="rounded px-1.5 py-0.5 text-left hover:bg-nexus-accent/10 hover:text-nexus-fg aria-[current]:font-semibold aria-[current]:text-nexus-fg"
                >
                  {place.name}
                </button>
              </span>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex gap-1" role="group" aria-label={t("systems")}>
              {STAR_MAP_SYSTEMS.filter((slug) => places.has(slug)).map(
                (slug) => (
                  <button
                    key={slug}
                    type="button"
                    onClick={() => select(slug)}
                    aria-pressed={current?.system === slug}
                    className="flex items-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-[12.5px] font-medium text-nexus-muted hover:border-nexus-accent/20 hover:text-nexus-fg aria-pressed:border-nexus-accent/50 aria-pressed:bg-nexus-accent/15 aria-pressed:text-nexus-fg"
                  >
                    <i
                      aria-hidden
                      className="size-2 rounded-full"
                      style={{
                        background: SYSTEM_LOOK[slug].color,
                        boxShadow: `0 0 8px ${SYSTEM_LOOK[slug].color}`,
                      }}
                    />
                    {places.get(slug)!.name}
                  </button>
                ),
              )}
            </div>
            <LayersMenu layers={layers} />
            {sharing && (
              <button
                type="button"
                onClick={() => setPositionOpen(true)}
                className="rounded-md border border-[#ff9f7a]/45 bg-[#ff9f7a]/10 px-2.5 py-1 text-[12px] font-medium text-[#ff9f7a] hover:bg-[#ff9f7a]/20"
              >
                {sharing.sharing.enabled && sharing.position
                  ? t("players.mySharing")
                  : t("players.myPosition")}
              </button>
            )}
          </div>
        </div>
      </div>
      {positionOpen && sharing && (
        <MyPositionDialog
          initial={sharing}
          systems={STAR_MAP_SYSTEMS.filter((slug) => places.has(slug)).map(
            (slug) => ({ slug, name: places.get(slug)!.name }),
          )}
          onClose={() => setPositionOpen(false)}
          onSaved={async (next) => {
            setSharing(next);
            await refreshPlayers();
          }}
        />
      )}

      {/* Zoom, recadrage et échelle, à côté du panneau */}
      <div className="pointer-events-none absolute right-3 bottom-[calc(42%+1.5rem)] flex flex-col items-end gap-2 md:top-3 md:right-[21.5rem] md:bottom-3 md:justify-between">
        <div className="pointer-events-auto grid overflow-hidden rounded-xl border border-nexus-accent/20 bg-nexus-bg/80 backdrop-blur-md">
          <button
            type="button"
            aria-label={t("zoomIn")}
            title={t("zoomIn")}
            onClick={() => scene.current?.zoomBy(0.6)}
            className={mapButton}
          >
            +
          </button>
          <button
            type="button"
            aria-label={t("zoomOut")}
            title={t("zoomOut")}
            onClick={() => scene.current?.zoomBy(1 / 0.6)}
            className={`${mapButton} border-t border-nexus-accent/20`}
          >
            −
          </button>
          <button
            type="button"
            aria-label={t("recenter")}
            title={t("recenter")}
            onClick={() => scene.current?.recenter()}
            className={`${mapButton} border-t border-nexus-accent/20`}
          >
            <svg
              viewBox="0 0 16 16"
              className="size-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden
            >
              <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" />
            </svg>
          </button>
        </div>
        <div ref={scaleBar} hidden className="star-map-scale" />
      </div>

      {/* Panneau du lieu regardé */}
      <aside
        ref={panel}
        aria-live="polite"
        className="absolute inset-x-3 bottom-3 flex max-h-[42%] flex-col overflow-hidden rounded-xl border border-nexus-accent/20 bg-nexus-bg/80 backdrop-blur-md md:inset-x-auto md:top-3 md:right-3 md:max-h-none md:w-80"
      >
        {followed ? (
          <PlayerCard
            player={followed}
            me={me}
            onClose={() => setPlayerId(null)}
          />
        ) : (
          <div className="relative grid grid-cols-[minmax(0,1fr)] gap-1.5 border-b border-nexus-accent/20 px-4 pt-4 pb-3">
            <button
              type="button"
              aria-expanded={!folded}
              onClick={() => setFolded(!folded)}
              className="absolute top-2.5 right-3 rounded-md border border-nexus-accent/25 px-2 py-1 text-xs text-nexus-muted md:hidden"
            >
              {folded ? t("unfold") : t("fold")}
            </button>
            <p className="flex items-center gap-2 pr-16 font-mono text-[10.5px] tracking-[0.12em] text-nexus-muted uppercase">
              <i
                aria-hidden
                className="size-2 rounded-full"
                style={{
                  background: systemColor,
                  boxShadow: `0 0 8px ${systemColor}`,
                }}
              />
              {current ? typeLabel(current) : t("verseType")}
              {parent ? ` · ${parent.name}` : ""}
            </p>
            <h2 className="text-2xl font-semibold text-balance break-words">
              {current ? current.name : t("verse")}
            </h2>
            {facts.length > 0 && (
              <dl className="flex flex-wrap gap-x-4 gap-y-1">
                {facts.map(([value, label]) => (
                  <div key={label} className="grid">
                    <dt className="order-2 text-[10.5px] tracking-[0.08em] text-nexus-tint-50 uppercase">
                      {label}
                    </dt>
                    <dd className="font-mono text-[13px] tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {current?.private && (
              <p className="w-fit rounded-full border border-[#c4b2ff]/45 px-2 py-0.5 text-[11.5px] font-semibold text-[#c4b2ff]">
                {current.private.org
                  ? t("privateShared", { org: current.private.org })
                  : t("privateOwn")}
              </p>
            )}
            {current?.marker && (
              <div className="grid gap-1.5 text-[13px]">
                <p className="flex w-fit items-center gap-1.5 rounded-full border border-nexus-accent/25 px-2 py-0.5 text-[11.5px]">
                  <i
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ background: current.marker.color }}
                  />
                  {current.marker.collection ?? tMarkers("none")}
                  {current.marker.org && (
                    <span className="text-[#c4b2ff]">
                      · {current.marker.org}
                    </span>
                  )}
                </p>
                {current.marker.note && (
                  <p className="leading-relaxed whitespace-pre-line">
                    {current.marker.note}
                  </p>
                )}
                <p className="text-xs text-nexus-muted">
                  {current.marker.owner
                    ? t("markerBy", {
                        owner: current.marker.owner,
                        when: format.relativeTime(
                          new Date(current.marker.createdAt),
                          now,
                        ),
                      })
                    : t("markerSince", {
                        when: format.relativeTime(
                          new Date(current.marker.createdAt),
                          now,
                        ),
                      })}
                </p>
              </div>
            )}
            {current?.approx && (
              <p className="text-xs text-nexus-muted">{t("approx")}</p>
            )}
            {current && !current.world && (
              <p className="text-xs text-nexus-muted">{t("unplaced")}</p>
            )}
            {current && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    select(
                      current.parentSlug && places.has(current.parentSlug)
                        ? current.parentSlug
                        : null,
                    )
                  }
                  className="rounded-md border border-nexus-accent/50 px-2.5 py-1 text-xs font-medium hover:bg-nexus-accent/15"
                >
                  {t("up")}
                </button>
                <Link
                  href={
                    current.marker ? "/marqueurs" : `/lieux/${current.slug}`
                  }
                  className="rounded-md border border-nexus-accent/20 px-2.5 py-1 text-xs font-medium text-nexus-muted hover:bg-nexus-accent/15 hover:text-nexus-fg"
                >
                  {current.marker ? t("openMarkers") : t("openPlace")}
                </Link>
                {surfaceHref && (current === body || current.normal) && (
                  <Link
                    href={surfaceHref}
                    className="rounded-md border border-nexus-accent/50 bg-nexus-accent/15 px-2.5 py-1 text-xs font-semibold hover:bg-nexus-accent/25"
                  >
                    {t("surfaceMap")}
                  </Link>
                )}
              </div>
            )}
            {current && rank >= 0 && siblings.length > 1 && (
              <nav
                aria-label={t("siblings")}
                className="mt-1 flex items-center justify-between gap-2 text-xs text-nexus-muted"
              >
                {([-1, 1] as const).map((offset) => (
                  <button
                    key={offset}
                    type="button"
                    onClick={() => select(sibling(offset)!.slug)}
                    onPointerEnter={() => highlight(sibling(offset)!.slug)}
                    onPointerLeave={() => highlight(null)}
                    className={`flex min-w-0 flex-1 items-center gap-1 rounded-md px-1.5 py-1 hover:bg-nexus-accent/10 hover:text-nexus-fg ${offset < 0 ? "-ml-1.5" : "order-3 -mr-1.5 flex-row-reverse"}`}
                    title={sibling(offset)!.name}
                  >
                    <span aria-hidden>{offset < 0 ? "‹" : "›"}</span>
                    <span className="truncate">{sibling(offset)!.name}</span>
                  </button>
                ))}
                <span className="order-2 shrink-0 font-mono text-[11px] tabular-nums">
                  {rank + 1} / {siblings.length}
                </span>
              </nav>
            )}
          </div>
        )}

        {(!folded || followed) && (
          <div
            ref={panelBody}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-16"
            onScroll={() => setTip(null)}
          >
            {shownPlayers.length > 0 && (
              <PlayersSection
                players={shownPlayers}
                me={me}
                onSelect={followPlayer}
              />
            )}
            {!followed && body && (
              <BiomeSection
                counts={biomeCounts}
                selected={biome}
                onSelect={(next) =>
                  setBiomeChoice(next && { body: body.slug, biome: next })
                }
              />
            )}
            {!followed && current?.type !== "region" && (
              <NearbySection
                title={t("nearby")}
                nearby={nearby}
                onSelect={select}
                onPreview={highlight}
              />
            )}
            {/* Un marqueur ne contient rien, et on n'y range pas d'objets. */}
            {!followed && !current?.marker && (
              <>
                <section className="px-4 pt-3">
                  <h3 className="mb-2 flex items-baseline justify-between text-[11px] font-semibold tracking-[0.1em] text-[#ffc76a] uppercase">
                    {t("yourItems")}
                    {inventory && lotCount > 0 && (
                      <small className="font-mono text-[11px] font-normal tracking-normal text-nexus-tint-50 normal-case">
                        {t("lotsSummary", {
                          lots: lotCount,
                          places: lots.length,
                        })}
                      </small>
                    )}
                  </h3>
                  {!inventory ? (
                    <div className="grid gap-2.5 rounded-lg border border-dashed border-nexus-accent/40 p-3 text-[13px] leading-relaxed text-nexus-muted">
                      {t("signInHint")}
                      <Link
                        href="/login"
                        className="justify-self-start rounded-md border border-nexus-accent/50 px-2.5 py-1 text-xs font-medium text-nexus-fg hover:bg-nexus-accent/15"
                      >
                        {t("signIn")}
                      </Link>
                    </div>
                  ) : lotCount === 0 ? (
                    <p className="text-[13px] text-nexus-muted">
                      {current
                        ? t("noItemsHere", { place: current.name })
                        : t("noItems")}
                    </p>
                  ) : (
                    <div className="grid">
                      {pageRows.map((group, index) =>
                        group.best !== undefined ? (
                          <div
                            key={group.key}
                            className="grid gap-1.5 border-b border-nexus-accent/10 py-2"
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="min-w-0 truncate text-[13.5px] font-medium">
                                {group.name}
                              </span>
                              <span className="shrink-0 font-mono text-[12.5px] tabular-nums">
                                {format.number(group.total)}
                                {group.unit ? ` ${group.unit}` : ""}
                                <span className="text-nexus-tint-50">
                                  {" · "}
                                  {t("bestQuality", { quality: group.best })}
                                </span>
                              </span>
                            </div>
                            {/* La qualité de 0 à 1000 ; un trait par lot, plus épais quand il pèse plus. */}
                            <div className="relative h-2.5 rounded-[3px] bg-nexus-accent/[0.08]">
                              {group.lots.map((entry) => {
                                const { lot, quantity } = entry;
                                const width =
                                  2 + 8 * Math.sqrt(quantity / biggestLot);
                                return (
                                  <span
                                    key={lot.id}
                                    tabIndex={0}
                                    aria-label={`${lotQuantity(quantity, group.unit)}, ${t("quality", { quality: lot.quality ?? 0 })}`}
                                    onPointerEnter={(event) =>
                                      showTip(event.currentTarget, group, entry)
                                    }
                                    onFocus={(event) =>
                                      showTip(event.currentTarget, group, entry)
                                    }
                                    onPointerLeave={() => setTip(null)}
                                    onBlur={() => setTip(null)}
                                    className="absolute inset-y-0 cursor-default rounded-[2px] bg-[#ffc76a]/85 outline-none hover:bg-white focus-visible:bg-white"
                                    style={{
                                      left: `calc(${(lot.quality ?? 0) / 10}% - ${width / 2}px)`,
                                      width,
                                    }}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        ) : (
                          <div key={group.key}>
                            {/* L'équipement n'a pas de qualité : une liste simple. */}
                            {pageRows[index - 1]?.best !== undefined && (
                              <h4 className="mt-3 mb-1 text-[11px] font-semibold tracking-[0.1em] text-[#ffc76a] uppercase">
                                {t("equipment")}
                              </h4>
                            )}
                            <div className="flex items-baseline justify-between gap-2 py-1 text-[13.5px]">
                              <span className="min-w-0 truncate">
                                {group.name}
                              </span>
                              <span className="shrink-0 font-mono text-[12.5px] tabular-nums">
                                × {format.number(group.total)}
                                {group.unit ? ` ${group.unit}` : ""}
                              </span>
                            </div>
                          </div>
                        ),
                      )}
                      {pageRows.some((group) => group.best !== undefined) && (
                        <p className="mt-1.5 font-mono text-[10.5px] text-nexus-tint-50">
                          {t("qualityLegend")}
                        </p>
                      )}
                    </div>
                  )}
                  {inventory && lotCount > 0 && (
                    <Pager page={page} pages={pages} onPage={setPage} />
                  )}
                  {inventory && !current && offMap > 0 && (
                    <p className="mt-2 text-xs text-nexus-tint-50">
                      {t("offMap", { count: offMap })}{" "}
                      <Link
                        href="/inventory"
                        className="underline hover:text-nexus-fg"
                      >
                        {t("openInventory")}
                      </Link>
                    </p>
                  )}
                </section>

                {current?.type === "region" && (
                  <NearbySection
                    title={t("markersHere")}
                    nearby={nearby}
                    onSelect={select}
                    onPreview={highlight}
                  />
                )}

                <section className="px-4 pt-4">
                  <h3 className="mb-1 flex items-baseline justify-between text-[11px] font-semibold tracking-[0.1em] text-nexus-muted uppercase">
                    {t("contains")}
                    <small className="font-mono font-normal text-nexus-tint-50">
                      {children.length}
                    </small>
                  </h3>
                  {children.length === 0 ? (
                    <p className="text-[13px] leading-relaxed text-nexus-muted">
                      {biome ? t("nothingInBiome") : t("nothingInside")}
                    </p>
                  ) : (
                    [...GROUP_ORDER, "star"].map((type) => {
                      const group = children.filter(
                        (child) =>
                          (child.marker ? "marker" : child.type) === type,
                      );
                      if (group.length === 0) return null;
                      const key = `${current?.slug ?? ""}:${type}`;
                      const shown = expanded.has(key)
                        ? group
                        : group.slice(0, GROUP_PREVIEW);
                      return (
                        <div key={type}>
                          <p className="mt-2.5 mb-1 flex justify-between text-[11.5px] text-nexus-tint-50">
                            <span>
                              {type !== "region"
                                ? t(`groups.${type}`)
                                : current?.type === "region"
                                  ? t("groups.cluster")
                                  : t("groups.sector")}
                            </span>
                            <span>{group.length}</span>
                          </p>
                          <div className="grid gap-px">
                            {shown.map((child) => {
                              const count = counts.get(child.slug) ?? 0;
                              return (
                                <ChildRow
                                  key={child.slug}
                                  place={child}
                                  lots={count}
                                  meta={
                                    child.type === "region"
                                      ? format.number(outpostsIn(child))
                                      : child.children.length > 0
                                        ? t("placesCount", {
                                            count: child.children.length,
                                          })
                                        : null
                                  }
                                  onSelect={select}
                                  onPreview={highlight}
                                />
                              );
                            })}
                          </div>
                          {group.length > shown.length && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpanded((previous) =>
                                  new Set(previous).add(key),
                                )
                              }
                              className="py-1 text-xs text-nexus-accent hover:underline"
                            >
                              {t("showMore", {
                                count: group.length - shown.length,
                              })}
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </aside>

      {/* Légende */}
      <div className="pointer-events-none absolute bottom-3 left-3 hidden gap-1.5 rounded-xl border border-nexus-accent/20 bg-nexus-bg/75 px-3 py-2.5 text-xs text-nexus-muted backdrop-blur-md md:grid">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <i
              className="star-map-marker"
              style={{ "--c": "#c9e4ff" } as React.CSSProperties}
            />
            {t("legend.bodies")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i
              className="star-map-marker city"
              style={{ "--c": "#7ff0d0" } as React.CSSProperties}
            />
            {t("legend.cities")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i
              className="star-map-marker station"
              style={{ "--c": "#9ed0ff" } as React.CSSProperties}
            />
            {t("legend.stations")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i
              className="star-map-marker outpost"
              style={{ "--c": "#a4b8c8" } as React.CSSProperties}
            />
            {t("legend.outposts")}
          </span>
          {hasPrivate && (
            <span className="inline-flex items-center gap-1.5 text-[#c4b2ff]">
              <i
                className="star-map-marker private"
                style={{ "--c": PRIVATE_MARKER_COLOR } as React.CSSProperties}
              />
              {t("legend.private")}
            </span>
          )}
          {shownPlayers.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[#ff9f7a]">
              <i
                className="star-map-avatar"
                style={{ width: 11, height: 11 }}
              />
              {t("legend.player")}
            </span>
          )}
          {markerCollections.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[#7ff0d0]">
              <i
                className="star-map-marker pin"
                style={{ "--c": "#7ff0d0" } as React.CSSProperties}
              />
              {t("legend.marker")}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <Chip count={3} />
            {t("legend.items")}
          </span>
        </div>
        <p className="text-[11.5px] text-nexus-tint-50">{t("legend.hint")}</p>
      </div>
      {tip &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-50 -translate-y-full rounded-md border border-[#ffc76a]/40 bg-nexus-shade-11 px-2 py-1 font-mono text-[11.5px] whitespace-nowrap text-nexus-fg shadow-lg"
            // Près du bord droit de l'écran, l'infobulle s'aligne à droite du
            // trait plutôt que de déborder.
            style={
              tip.x > window.innerWidth - 180
                ? { right: window.innerWidth - tip.x - 8, top: tip.y - 6 }
                : { left: tip.x, top: tip.y - 6, translate: "-50% -100%" }
            }
          >
            {tip.text}
          </div>,
          document.body,
        )}
    </div>
  );
}
