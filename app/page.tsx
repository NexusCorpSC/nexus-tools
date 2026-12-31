import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import {
  ArchiveBoxIcon,
  BeakerIcon,
  ChatBubbleLeftRightIcon,
  CodeBracketIcon,
  CubeIcon,
  CpuChipIcon,
  FlagIcon,
  PencilSquareIcon,
  ShoppingCartIcon,
  StarIcon,
  TruckIcon,
  UserGroupIcon,
  UsersIcon,
  WrenchScrewdriverIcon,
} from "@heroicons/react/24/outline";

import GlowBackground from "@/components/glow-background";
import FeatureCard from "@/components/feature-card";
import NexusAppShowcase from "@/components/nexus-app-showcase";
import ToolCard from "@/components/tool-card";
import { NewYearHero } from "@/components/season/new-year-hero";
import { getSeason } from "@/lib/season";
import { TimelineLiveBanner } from "./timeline/live-banner";
import LinkButton from "@/components/ui/link-button";
import ImgCrafting from "./img-crafting.png";
import ImgReputation from "./img-reputation.png";
import ImgShopping from "./img-shopping.png";

export const metadata: Metadata = {
  title: "Accueil",
  description:
    "Nexus Tools — la boîte à outils communautaire pour Star Citizen. Marketplace, artisanat, inventaire, cargo, raffinage, missions, réputations, organisations, escouades, bloc-notes et application de bureau.",
  openGraph: {
    title: "Nexus Tools — Star Citizen Community Tools",
    description:
      "Marketplace, crafting, réputations et organisations pour les joueurs de Star Citizen.",
    url: "https://tools.services.nexus",
  },
};

const tools = [
  { key: "items", href: "/items", icon: CubeIcon },
  { key: "inventory", href: "/inventory", icon: ArchiveBoxIcon },
  { key: "cargo", href: "/industry/cargo", icon: TruckIcon },
  { key: "refining", href: "/industry/refine", icon: BeakerIcon },
  { key: "missions", href: "/missions", icon: FlagIcon },
  { key: "organizations", href: "/orgs", icon: UserGroupIcon },
  { key: "notes", href: "/notes", icon: PencilSquareIcon },
  { key: "squads", href: "/squads", icon: UsersIcon },
  { key: "orders", href: "/shopping/my-orders", icon: ChatBubbleLeftRightIcon },
  { key: "mcp", href: "/developers", icon: CpuChipIcon },
] as const;

export default async function Home() {
  const [t, season] = await Promise.all([
    getTranslations("HomePage"),
    getSeason(),
  ]);

  return (
    <div className="relative overflow-hidden">
      <GlowBackground />
      {season.active && <div className="season-garland" />}

      {/* Hero */}
      <section className="relative mx-auto max-w-5xl px-6 pt-20 pb-16 text-center lg:px-8">
        <TimelineLiveBanner />
        {season.active ? (
          <NewYearHero now={season.now} title={t("title")} />
        ) : (
          <>
            <div className="inline-flex items-center gap-2 rounded-full border border-nexus-accent/30 bg-nexus-accent/10 px-4 py-1.5 text-xs font-medium text-nexus-accent mb-8 backdrop-blur-sm">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-nexus-accent opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-nexus-accent" />
              </span>
              Star Citizen · Community Tools
            </div>

            <h1 className="text-5xl font-bold tracking-tight text-nexus-fg sm:text-6xl lg:text-7xl">
              {t("title")}
            </h1>
          </>
        )}
        <p className="mx-auto mt-6 max-w-2xl text-lg text-nexus-accent leading-relaxed">
          {t("intro1")}
        </p>
        <p className="mx-auto mt-4 max-w-2xl text-sm text-nexus-accent/90 leading-relaxed">
          {t("intro2")}
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
          <LinkButton href="/shopping">
            {t("features.marketplace.title")}
          </LinkButton>
          <LinkButton href="#tools" variant="ghost">
            {t("tools.cta")}
          </LinkButton>
        </div>
      </section>

      {/* Features grid */}
      <div className="mx-auto max-w-7xl px-6 lg:px-8">
        <p className="text-center text-xs font-semibold uppercase tracking-widest text-nexus-accent/75 mb-4">
          {t("features.subtitle")}
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:grid-rows-2">
          {/* Marketplace — tall left */}
          <div className="lg:row-span-2">
            <FeatureCard
              href="/shopping"
              icon={<ShoppingCartIcon className="h-5 w-5 text-nexus-accent" />}
              title={t("features.marketplace.title")}
              description={t("features.marketplace.description")}
              className="min-h-[460px]"
            >
              <div className="relative flex-1 overflow-hidden mx-8 mb-0 rounded-t-xl">
                <Image
                  className="w-full h-full object-cover object-top opacity-80 group-hover:opacity-100 group-hover:scale-[1.02] transition-all duration-500"
                  src={ImgShopping}
                  alt=""
                />
                <div className="absolute inset-0 bg-gradient-to-t from-nexus-bg via-transparent to-transparent" />
              </div>
            </FeatureCard>
          </div>

          {/* Crafting — top middle */}
          <div>
            <FeatureCard
              href="/crafting"
              icon={
                <WrenchScrewdriverIcon className="h-5 w-5 text-nexus-accent" />
              }
              title={t("features.crafting.title")}
              description={t("features.crafting.description")}
              className="min-h-[220px]"
            >
              <div className="flex flex-1 items-end justify-center px-8 pb-6 overflow-hidden">
                <Image
                  className="w-full max-w-[200px] opacity-70 group-hover:opacity-90 group-hover:scale-[1.03] transition-all duration-500"
                  alt=""
                  src={ImgCrafting}
                />
              </div>
            </FeatureCard>
          </div>

          {/* Reputation — bottom middle */}
          <div className="lg:col-start-2 lg:row-start-2">
            <FeatureCard
              href="/reps"
              icon={<StarIcon className="h-5 w-5 text-nexus-accent" />}
              title={t("features.reputation.title")}
              description={t("features.reputation.description")}
              className="min-h-[220px]"
            >
              <div className="flex flex-1 items-center overflow-hidden px-8 pb-4">
                <Image
                  className="h-28 w-auto object-cover opacity-70 group-hover:opacity-90 transition-all duration-500"
                  src={ImgReputation}
                  alt=""
                />
              </div>
            </FeatureCard>
          </div>

          {/* Developers — tall right */}
          <div className="lg:row-span-2">
            <FeatureCard
              href="/developers"
              icon={<CodeBracketIcon className="h-5 w-5 text-nexus-accent" />}
              title={t("features.developers.title")}
              description={t("features.developers.description")}
              className="min-h-[460px]"
            >
              <div className="relative flex-1 mx-8 mb-0 rounded-t-xl overflow-hidden bg-nexus-deep border-t border-x border-nexus-accent/10">
                <div className="flex items-center gap-1.5 px-4 py-3 border-b border-nexus-accent/10">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F57]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FFBD2E]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#28C840]" />
                </div>
                <pre className="p-4 text-xs leading-relaxed font-mono text-nexus-accent/80 overflow-hidden">
                  <span className="text-nexus-accent/75">
                    {"// Fetch player reputations"}
                  </span>
                  {"\n"}
                  <span className="text-nexus-bright">{"const "}</span>
                  <span className="text-nexus-accent">{"players "}</span>
                  <span className="text-nexus-bright">{"= await"}</span>
                  {"\n"}
                  {"  "}
                  <span className="text-nexus-bright">{"fetch("}</span>
                  <span className="text-nexus-accent/80">
                    {"\n    'https://tools.services"}
                  </span>
                  <span className="text-nexus-accent/80">
                    {".nexus/api/reps'"}
                  </span>
                  <span className="text-nexus-bright">{"\n  );"}</span>
                  {"\n"}
                  <span className="text-nexus-bright">{"const "}</span>
                  <span className="text-nexus-accent">{"data "}</span>
                  <span className="text-nexus-bright">{"= await"}</span>
                  {"\n"}
                  {"  "}
                  <span className="text-nexus-accent">{"players"}</span>
                  <span className="text-nexus-bright">{".json();"}</span>
                </pre>
              </div>
            </FeatureCard>
          </div>
        </div>
      </div>

      {/* Toute la boîte à outils */}
      <section
        id="tools"
        className="relative mx-auto max-w-7xl scroll-mt-24 px-6 py-20 lg:px-8"
      >
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-nexus-accent/75">
            {t("tools.eyebrow")}
          </p>
          <h2 className="mt-4 text-3xl font-bold tracking-tight text-nexus-fg sm:text-4xl">
            {t("tools.title")}
          </h2>
          <p className="mt-4 text-base leading-relaxed text-nexus-accent/80">
            {t("tools.subtitle")}
          </p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {tools.map(({ key, href, icon: Icon }) => (
            <ToolCard
              key={key}
              href={href}
              icon={<Icon className="h-5 w-5 text-nexus-accent" />}
              title={t(`tools.items.${key}.title`)}
              description={t(`tools.items.${key}.description`)}
              tag={t(`tools.items.${key}.tag`)}
            />
          ))}
        </div>
      </section>

      {/* Application de bureau */}
      <NexusAppShowcase />
    </div>
  );
}
