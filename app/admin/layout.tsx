import { ClientMessages } from "@/i18n/client-messages";
import { isAdmin } from "@/lib/permissions";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default async function Layout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (!(await isAdmin())) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-12">
        <div className="w-full max-w-xl rounded-2xl border border-nexus-accent/20 bg-nexus-panel/70 p-8 text-center shadow-xl shadow-black/20 backdrop-blur-sm">
          <h1 className="mb-4 text-2xl font-bold text-nexus-bright">
            Accès refusé
          </h1>
          <p className="mb-6 text-nexus-accent/80">
            Vous n&apos;avez pas les permissions nécessaires pour accéder à cette
            page.
          </p>
          <Button asChild>
            <Link href="/">Retour à l&apos;accueil</Link>
          </Button>
        </div>
      </div>
    );
  }

  return <ClientMessages section="admin">{children}</ClientMessages>;
}
