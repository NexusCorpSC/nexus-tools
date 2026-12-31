import type { Metadata } from "next";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Admin — Blueprints",
  description: "Administration des blueprints Nexus Tools.",
  robots: { index: false, follow: false },
};

export default function AdminBlueprintsPage() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-xl rounded-2xl border border-nexus-accent/20 bg-nexus-panel/70 p-8 text-center shadow-xl shadow-black/20 backdrop-blur-sm">
        <h1 className="mb-4 text-2xl font-bold text-nexus-bright">Blueprints</h1>
        <p className="mb-6 text-nexus-accent/80">
          Exportez tous les blueprints de la base de données au format CSV.
        </p>
        <Button asChild>
          <a href="/api/admin/blueprints/export" download>
            Télécharger en CSV
          </a>
        </Button>
      </div>
    </div>
  );
}
