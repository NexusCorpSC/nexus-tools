"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setOrderMeetingAction } from "@/app/shopping/order-actions";

const noSubscribe = () => () => {};

/**
 * Une date dans le fuseau et la langue du navigateur de celui qui la lit.
 * Le serveur ne connaît pas ce fuseau : il écrit l'heure UTC, marquée comme
 * telle, que le navigateur remplace aussitôt par l'heure locale.
 */
export function LocalDateTime({
  iso,
  weekday = true,
}: {
  iso: string;
  weekday?: boolean;
}) {
  const locale = useLocale();
  const inBrowser = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const text = new Intl.DateTimeFormat(locale, {
    ...(weekday && { weekday: "short" }),
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    ...(!inBrowser && { timeZone: "UTC", timeZoneName: "short" }),
  }).format(new Date(iso));
  return <time dateTime={iso}>{text}</time>;
}

/** Un pseudo à recopier en jeu, avec son bouton de copie. */
export function CopyHandle({ handle }: { handle: string }) {
  const t = useTranslations("Orders");
  const [copied, setCopied] = useState(false);
  const Icon = copied ? CheckIcon : CopyIcon;
  return (
    <span className="flex h-10 items-center gap-2 rounded-lg bg-nexus-deep/70 pr-1 pl-3">
      <span className="flex-1 truncate font-mono text-sm text-nexus-bright">
        {handle}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("meeting.copyHandle", { handle })}
        title={
          copied ? t("meeting.copied") : t("meeting.copyHandle", { handle })
        }
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(handle);
          } catch {
            return;
          }
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        <Icon />
      </Button>
    </span>
  );
}

/** « 2026-12-06T21:00 » pour un champ datetime-local, dans le fuseau local. */
function toLocalInput(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Le magasin fixe ou change l'heure et la précision du lieu de remise. */
export function MeetingEditor({
  orderId,
  at,
  spot,
}: {
  orderId: string;
  at?: string;
  spot?: string;
}) {
  const t = useTranslations("Orders");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState(() => toLocalInput(at));
  const [where, setWhere] = useState(spot ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => {
          setWhen(toLocalInput(at));
          setWhere(spot ?? "");
          setOpen(true);
        }}
      >
        {at || spot ? t("meeting.edit") : t("meeting.set")}
      </Button>
    );
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        startTransition(async () => {
          const result = await setOrderMeetingAction(orderId, {
            // Le champ est en heure locale : la date part en ISO, donc en UTC.
            at: when ? new Date(when).toISOString() : undefined,
            spot: where,
          });
          if (result.error) {
            setError(t(`meeting.errors.${result.error}`));
            return;
          }
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <label className="block space-y-1 text-xs">
        <span className="text-nexus-accent/80">{t("meeting.when")}</span>
        <Input
          type="datetime-local"
          value={when}
          onChange={(event) => setWhen(event.target.value)}
        />
      </label>
      <label className="block space-y-1 text-xs">
        <span className="text-nexus-accent/80">{t("meeting.spot")}</span>
        <Input
          value={where}
          maxLength={120}
          placeholder={t("meeting.spotPlaceholder")}
          onChange={(event) => setWhere(event.target.value)}
        />
      </label>
      {error && <p className="text-xs text-red-300">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={isPending} className="flex-1">
          {t("meeting.save")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
          disabled={isPending}
        >
          {t("meeting.cancel")}
        </Button>
      </div>
    </form>
  );
}
