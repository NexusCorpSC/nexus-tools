import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbSeparator,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Industrie",
  description:
    "Outils industriels pour Star Citizen : gestion du raffinage de minerais, planification du cargo et optimisation de votre chaîne de production.",
  openGraph: {
    title: "Industrie — Nexus Tools",
    description:
      "Gérez vos opérations industrielles dans Star Citizen : raffinage, production et plus.",
    url: "https://tools.services.nexus/industry",
  },
};

export default function IndustryPage() {
  const t = useTranslations("Industry");
  return (
    <div className="m-2 mx-auto max-w-7xl space-y-4 rounded-2xl border border-nexus-accent/15 bg-nexus-panel/60 p-6 shadow-xl shadow-black/20 backdrop-blur-sm">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="/">{t("home")}</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{t("industry")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href="/industry/refine">{t("refine")}</Link>
        </Button>
        <Button asChild>
          <Link href="/industry/cargo">{t("cargo")}</Link>
        </Button>
        <Button asChild>
          <Link href="/industry/radar">{t("radar")}</Link>
        </Button>
        <Button asChild>
          <Link href="/industry/aaron-halo">{t("aaronHalo")}</Link>
        </Button>
      </div>
    </div>
  );
}
