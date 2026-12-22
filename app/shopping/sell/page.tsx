import db from "@/lib/db";
import { ObjectId } from "bson";
import type { Metadata } from "next";
import { User } from "@/app/(auth)/profile/page";
import { Shop } from "@/lib/shop-items";
import { addArticleToShop } from "@/app/shopping/actions";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PAGE_SHELL } from "@/app/shopping/ui";
import { SellForm } from "./sell-form";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Vendre un article",
  description:
    "Mettez en vente un article ou un service sur le Marketplace Nexus Tools.",
  robots: { index: false, follow: false },
};

export default async function SellPage({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string }>;
}) {
  const t = await getTranslations("ShoppingNewItem");
  const { shop: wantedShopId } = await searchParams;

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session || !session.user) {
    redirect(`/login?callbackUrl=${encodeURIComponent("/shopping/sell")}`);
  }

  const user = await db
    .db()
    .collection<User>("users")
    .findOne({ _id: new ObjectId(session.user.id) });

  if (!user) {
    redirect(`/login?callbackUrl=${encodeURIComponent("/shopping/sell")}`);
  }

  const userShops = await db
    .db()
    .collection<Shop>("shops")
    .find({ sellers: user._id })
    .toArray();
  // Le magasin demandé par le back-office, sinon celui par défaut.
  const selectedShop =
    userShops.find((shop) => shop.id === wantedShopId) ??
    userShops.find((shop) => shop.id === user.defaultShopId);

  if (userShops.length === 0) {
    return (
      <div className={cn(PAGE_SHELL, "max-w-3xl")}>
        <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>

        <p>{t("noShop.error")}</p>

        <p>{t("noShop.explanation")}</p>

        <Button asChild>
          <Link prefetch={false} rel="nofollow" href="/shops/new">{t("noShop.open")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className={PAGE_SHELL}>
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight text-[#C9E4FF]">
          {t("title")}
        </h1>
      </div>
      <SellForm
        shops={userShops.map((shop) => ({
          id: shop.id,
          name: shop.name,
          ...(shop.logo && { logo: shop.logo }),
        }))}
        selectedShopId={selectedShop?.id}
        action={addArticleToShop}
      />
    </div>
  );
}
