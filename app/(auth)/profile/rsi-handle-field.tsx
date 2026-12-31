"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { saveRsiHandle } from "./rsi-handle-actions";

/** Le pseudo RSI, que la marketplace montre au rendez-vous d'une commande. */
export function RsiHandleField({ initial }: { initial: string | null }) {
  const t = useTranslations("Profile");
  const [value, setValue] = useState(initial ?? "");
  const [saved, setSaved] = useState(initial ?? "");
  const [isPending, startTransition] = useTransition();
  const dirty = value.trim() !== saved;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const result = await saveRsiHandle(value);
      if (!result.ok) {
        toast.error(t("rsiHandleInvalid"));
        return;
      }
      setSaved(result.handle ?? "");
      setValue(result.handle ?? "");
      toast.success(t("rsiHandleSaved"));
    });
  }

  return (
    <form onSubmit={submit} className="space-y-1.5">
      <label
        htmlFor="rsi-handle"
        className="block text-xs font-medium tracking-wider text-nexus-tint-69 uppercase"
      >
        {t("rsiHandle")}
      </label>
      <div className="flex gap-2">
        <Input
          id="rsi-handle"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={t("rsiHandlePlaceholder")}
          maxLength={32}
          pattern="[A-Za-z0-9_\-]{3,32}"
          autoComplete="off"
          className="font-mono"
        />
        <Button type="submit" disabled={!dirty || isPending}>
          {t("rsiHandleSave")}
        </Button>
      </div>
      <p className="text-xs text-nexus-soft">{t("rsiHandleHelp")}</p>
    </form>
  );
}
