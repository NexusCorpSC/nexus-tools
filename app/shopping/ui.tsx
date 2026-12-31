import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  Box,
  CircuitBoard,
  Cpu,
  Crosshair,
  Gem,
  Pill,
  Rocket,
  Shield,
  Target,
  Truck,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { MapPinIcon } from "@heroicons/react/24/outline";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/lib/shop-orders";
import type { ListingFamily } from "@/lib/listing-categories";

/**
 * La page de la marketplace posée sur le fond nuit, comme l'accueil : les
 * sections portent leurs propres cartes, sans grand panneau autour.
 */
export const PAGE_SHELL =
  "relative mx-auto w-full max-w-7xl space-y-8 px-4 py-6 sm:px-6 lg:px-8";

/** Une carte de verre, la brique des sections. */
export const GLASS_CARD =
  "rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 shadow-xl shadow-black/20 backdrop-blur-sm";

/** Le conteneur sombre commun à toutes les pages de la marketplace. */
export const PAGE_PANEL =
  "m-2 mx-auto space-y-6 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm";

/** Un bloc de texte (message, réponse) posé sur le conteneur. */
export const TEXT_BOX =
  "whitespace-pre-wrap rounded-xl border border-nexus-accent/15 bg-nexus-bg/50 p-4 text-sm";

/** Une ligne cliquable d'une liste (commandes, outils du back-office). */
export const ROW_LINK =
  "block rounded-xl border border-nexus-accent/25 bg-nexus-bg/50 px-4 py-3 transition-colors hover:border-nexus-accent/50";

export const MUTED = "text-nexus-accent/80";

const STATUS_TONE: Record<OrderStatus, string> = {
  PENDING: "border-amber-300/50 text-amber-200",
  QUOTED: "border-sky-300/40 text-sky-200",
  CONFIRMED: "border-emerald-300/40 text-emerald-200",
  ACCEPTED: "border-emerald-300/40 text-emerald-200",
  READY: "border-violet-300/40 text-violet-200",
  DELIVERED: "border-nexus-accent/40 text-nexus-bright",
  REFUSED: "border-red-300/40 text-red-200",
  CANCELLED: "border-nexus-accent/25 text-nexus-accent/80",
};

/** L'état d'une commande, dans la même pastille que les contributions. */
export function OrderStatusBadge({
  status,
  label,
}: {
  status: OrderStatus;
  label: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded border px-2 text-xs font-semibold",
        STATUS_TONE[status],
      )}
    >
      {label}
    </span>
  );
}

const TAG_TONE = {
  ok: "bg-emerald-300/12 text-emerald-200",
  warn: "bg-amber-300/12 text-amber-200",
  bad: "bg-red-300/12 text-red-200",
  info: "bg-sky-300/12 text-sky-200",
  dim: "bg-nexus-accent/8 text-nexus-accent/80",
} as const;

/** Une petite étiquette d'état : stock, type d'annonce. */
export function Tag({
  tone,
  children,
  className,
}: {
  tone: keyof typeof TAG_TONE;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded px-1.5 text-xs font-semibold whitespace-nowrap",
        TAG_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** L'étiquette de stock d'une annonce, sur les cartes comme sur la fiche. */
export function stockTag(
  type: "OBJECT" | "SERVICE",
  available: number,
): { tone: keyof typeof TAG_TONE; key: string; count: number } {
  if (type === "SERVICE") return { tone: "info", key: "onQuote", count: 0 };
  if (available <= 0) return { tone: "bad", key: "soldOut", count: 0 };
  if (available === 1) return { tone: "warn", key: "lastOne", count: 1 };
  return { tone: "ok", key: "available", count: available };
}

const LOGO_TONES = ["#CCE7FF", "#9EE6C4", "#F6CF94", "#FFB3B3", "#C9B8FF"];

/** Le logo d'un magasin, ou ses initiales dans une pastille de couleur stable. */
export function ShopLogo({
  name,
  logo,
  className,
}: {
  name: string;
  logo?: string;
  className?: string;
}) {
  if (logo) {
    return (
      <Image
        alt=""
        src={logo}
        width={72}
        height={72}
        className={cn("size-9 shrink-0 rounded-lg object-cover", className)}
      />
    );
  }
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase())
      .join("") || "?";
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-lg text-sm font-bold text-nexus-abyss",
        className,
      )}
      style={{ background: LOGO_TONES[hash % LOGO_TONES.length] }}
    >
      {initials}
    </span>
  );
}

/** L'icône de chaque famille d'annonces, sur les visuels et les tuiles. */
export const FAMILY_ICON: Record<ListingFamily, LucideIcon> = {
  shipWeapon: Crosshair,
  fpsWeapon: Target,
  weaponGear: Zap,
  armor: Shield,
  shipComponent: Cpu,
  ship: Rocket,
  vehicle: Truck,
  resource: Gem,
  consumable: Pill,
  electronics: CircuitBoard,
  service: Wrench,
  other: Box,
};

/** Le halo et la grille du visuel de remplacement. */
const VISUAL_BG =
  "relative isolate overflow-hidden bg-[radial-gradient(110%_80%_at_30%_15%,rgba(158,208,255,0.22),transparent_60%),linear-gradient(150deg,#0e4569,#061e30)] after:absolute after:inset-0 after:-z-10 after:bg-[linear-gradient(rgba(158,208,255,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(158,208,255,0.07)_1px,transparent_1px)] after:bg-size-[22px_22px] after:mask-[radial-gradient(circle_at_50%_60%,#000,transparent_75%)]";

/**
 * Le visuel d'une annonce : sa photo, ou à défaut l'icône de sa famille sur
 * la grille du site, avec la catégorie en capitales.
 */
export function ListingVisual({
  image,
  family,
  caption,
  className,
  width = 400,
  height = 250,
  iconClassName,
  alt = "",
}: {
  image?: string | null;
  family: ListingFamily;
  /** Écrit en bas à gauche du visuel de remplacement. */
  caption?: string;
  className?: string;
  width?: number;
  height?: number;
  iconClassName?: string;
  /** Texte de la photo quand elle est le visuel principal ; vide sur une carte déjà titrée. */
  alt?: string;
}) {
  if (image) {
    return (
      <Image
        alt={alt}
        src={image}
        width={width}
        height={height}
        className={cn("object-cover", className)}
      />
    );
  }
  const Icon = FAMILY_ICON[family];
  return (
    <div aria-hidden="true" className={cn(VISUAL_BG, className)}>
      <Icon
        strokeWidth={1.4}
        className={cn(
          "absolute inset-0 m-auto size-[38%] text-nexus-bright/75",
          iconClassName,
        )}
      />
      {caption && (
        <span className="absolute bottom-2 left-2.5 right-2.5 truncate font-mono text-[10.5px] font-semibold tracking-wider text-nexus-accent/80 uppercase">
          {caption}
        </span>
      )}
    </div>
  );
}

/** La pastille à point lumineux posée au-dessus des titres, comme l'accueil. */
export function PagePill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex w-fit items-center gap-2 rounded-full border border-nexus-accent/30 bg-nexus-accent/10 px-3.5 py-1 text-xs font-medium text-nexus-accent backdrop-blur-sm">
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full rounded-full bg-nexus-accent opacity-75 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2 rounded-full bg-nexus-accent" />
      </span>
      {children}
    </span>
  );
}

/** La tuile carrée bordée qui porte une icône au trait. */
export function IconTile({
  icon: Icon,
  className,
}: {
  icon: LucideIcon;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-lg border border-nexus-accent/25 bg-nexus-accent/8 text-nexus-accent",
        className,
      )}
    >
      <Icon className="size-[18px]" strokeWidth={1.6} />
    </span>
  );
}

/** Une annonce dans une grille : visuel, nom, lieu, prix, magasin. */
export function ListingCard({
  href,
  name,
  image,
  family,
  caption,
  details,
  location,
  price,
  tag,
  shop,
}: {
  href: string;
  name: string;
  image?: string | null;
  family: ListingFamily;
  caption?: string;
  details?: string;
  location?: string;
  price: string;
  tag: { tone: keyof typeof TAG_TONE; label: string };
  shop?: { href: string; name: string; logo?: string };
}) {
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 transition-colors hover:border-nexus-accent/45">
      <ListingVisual
        image={image}
        family={family}
        caption={caption}
        className="aspect-16/10 w-full"
      />
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3 className="font-semibold text-nexus-fg">
          <Link href={href} className="after:absolute after:inset-0">
            {name}
          </Link>
        </h3>
        {details && <p className={cn("text-xs", MUTED)}>{details}</p>}
        {location && (
          <p className={cn("flex items-center gap-1 text-xs", MUTED)}>
            <MapPinIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{location}</span>
          </p>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1.5">
          <span className="font-mono font-semibold text-nexus-bright">
            {price}
          </span>
          <Tag tone={tag.tone}>{tag.label}</Tag>
        </div>
      </div>
      {shop && (
        <Link
          href={shop.href}
          className={cn(
            "relative z-10 flex items-center gap-2 border-t border-nexus-accent/15 px-3 py-2 text-xs transition-colors hover:text-nexus-bright",
            MUTED,
          )}
        >
          <ShopLogo
            name={shop.name}
            logo={shop.logo}
            className="size-5 rounded text-[9px]"
          />
          <span className="truncate">{shop.name}</span>
        </Link>
      )}
    </article>
  );
}

/** Un magasin dans une liste : logo, nom et une ligne de chiffres. */
export function ShopCard({
  href,
  name,
  logo,
  meta,
}: {
  href: string;
  name: string;
  logo?: string;
  meta: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 px-3.5 py-3 transition-colors hover:border-nexus-accent/45"
    >
      <ShopLogo name={name} logo={logo} className="size-10" />
      <span className="min-w-0">
        <span className="block truncate font-semibold text-nexus-fg">
          {name}
        </span>
        <span className={cn("block truncate text-xs", MUTED)}>{meta}</span>
      </span>
    </Link>
  );
}
