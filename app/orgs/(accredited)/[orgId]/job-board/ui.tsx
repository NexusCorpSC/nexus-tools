import type { ReactNode } from "react";
import { ClipboardCheck, Crosshair, Package, ShieldHalf } from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  ContractDelivery,
  ContractKind,
  ContractStatus,
  DeliveryStatus,
  OrgContract,
} from "@/types/job-board";

/**
 * Ce que les pages du Job Board partagent : la teinte or du Job Board (les
 * demandes ont le cuivre), les pastilles d'état et la barre d'avancement.
 * Les panneaux, champs et tuiles sont ceux du tableau des demandes. Rien ici
 * n'appelle de hook : pages serveur et composants client l'importent pareil.
 */

export {
  Chip,
  FIELD,
  Fact,
  GHOST_BUTTON,
  GHOST_BUTTON_SM,
  MUTED,
  PAGE_PANEL,
} from "@/app/demandes/ui";

export const GOLD = "#F5C46B";

/** Le bouton propre au Job Board : « M'engager », « Publier », « Valider ». */
export const JOB_BUTTON =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#F5C46B] px-3.5 text-sm font-semibold text-nexus-abyss transition-colors hover:bg-[#FAD892] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#F5C46B]/60 disabled:pointer-events-none disabled:opacity-50";

export const JOB_BUTTON_SM =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md bg-[#F5C46B] px-2.5 text-xs font-semibold text-nexus-abyss transition-colors hover:bg-[#FAD892] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-[#F5C46B]/60 disabled:pointer-events-none disabled:opacity-50";

export const DANGER_BUTTON_SM =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-red-300/40 px-2.5 text-xs font-medium text-red-200 transition-colors hover:bg-red-300/10 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-red-300/60 disabled:pointer-events-none disabled:opacity-50";

export const LABEL = "mb-1 block text-xs font-medium text-nexus-soft";

const KIND_ICON = {
  collect: Package,
  mission: Crosshair,
  patrol: ShieldHalf,
  task: ClipboardCheck,
} as const;

export function KindIcon({ kind, className }: { kind: ContractKind; className?: string }) {
  const Icon = KIND_ICON[kind];
  return <Icon aria-hidden="true" className={cn("size-4 text-[#F5C46B]", className)} />;
}

const CONTRACT_STATUS_TONE: Record<ContractStatus, string> = {
  OPEN: "bg-[#F5C46B]/12 text-[#F5C46B]",
  TAKEN: "bg-sky-300/12 text-sky-200",
  FILLED: "bg-emerald-300/12 text-emerald-200",
  EXPIRED: "bg-nexus-accent/8 text-nexus-accent/80",
  CLOSED: "bg-nexus-accent/8 text-nexus-accent/80",
};

const DELIVERY_STATUS_TONE: Record<DeliveryStatus, string> = {
  PENDING: "bg-sky-300/12 text-sky-200",
  VALIDATED: "bg-emerald-300/12 text-emerald-200",
  REFUSED: "bg-red-300/10 text-red-200",
  WITHDRAWN: "bg-nexus-accent/8 text-nexus-accent/80",
};

export function Pill({
  status,
  kind,
  children,
}: {
  status: ContractStatus | DeliveryStatus;
  kind: "contract" | "delivery";
  children: ReactNode;
}) {
  const tone =
    kind === "contract"
      ? CONTRACT_STATUS_TONE[status as ContractStatus]
      : DELIVERY_STATUS_TONE[status as DeliveryStatus];
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded px-1.5 font-mono text-[11px] font-bold tracking-wide whitespace-nowrap uppercase",
        tone,
      )}
    >
      {children}
    </span>
  );
}

export function PriorityPill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-5 shrink-0 items-center rounded bg-[#F5C46B] px-1.5 font-mono text-[11px] font-bold tracking-wide text-nexus-abyss uppercase">
      {children}
    </span>
  );
}

/**
 * L'avancement : le validé (plein), l'en-attente de validation (hachuré),
 * le promis (contour). Seul le validé remplit le contrat.
 */
export function ContractProgress({
  contract,
  label,
}: {
  contract: Pick<OrgContract, "target" | "validated" | "pending" | "promised">;
  label: string;
}) {
  const part = (value: number) =>
    contract.target > 0 ? Math.max(0, Math.min(100, (value / contract.target) * 100)) : 0;
  const validated = part(contract.validated);
  const pending = Math.min(100 - validated, part(contract.pending));
  const promised = Math.min(100 - validated - pending, part(contract.promised));
  return (
    <div
      className="flex h-1.5 overflow-hidden rounded-full bg-nexus-shade-29"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={contract.target}
      aria-valuenow={contract.validated}
    >
      <span className="block h-full bg-[#F5C46B]" style={{ width: `${validated}%` }} />
      <span
        className="block h-full bg-[repeating-linear-gradient(135deg,#F5C46B99_0_3px,transparent_3px_6px)]"
        style={{ width: `${pending}%` }}
      />
      <span
        className="block h-full shadow-[inset_0_0_0_1px_#F5C46B66]"
        style={{ width: `${promised}%` }}
      />
    </div>
  );
}

/** « 4,2 / 10 SCU » : une quantité dans l'unité du contrat. */
export function qty(value: number, unit?: string): string {
  const shown = String(Math.round(value * 100) / 100);
  return unit ? `${shown} ${unit}` : shown;
}

export function deliveryAnchor(delivery: Pick<ContractDelivery, "id">): string {
  return `livraison-${delivery.id}`;
}
