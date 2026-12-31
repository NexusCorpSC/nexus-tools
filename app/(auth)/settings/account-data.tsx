"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { deleteAccountAction, type DeleteAccountResult } from "./actions";

/** Télécharger ses données, et supprimer son compte. */
export function AccountDataSection({ email }: { email: string }) {
  const t = useTranslations("AccountData");
  return (
    <section className="space-y-3">
      <h2 id="donnees" className="scroll-mt-20 pt-4 text-xl font-semibold">
        {t("title")}
      </h2>
      <p className="text-sm text-nexus-accent/80">{t("exportIntro")}</p>
      <Button asChild variant="outline">
        {/* Un fichier servi par une route : pas une page à précharger. */}
        <a href="/api/me/export" download>
          {t("export")}
        </a>
      </Button>
      <p className="pt-2 text-sm text-nexus-accent/80">{t("deleteIntro")}</p>
      <DeleteAccountDialog email={email} />
    </section>
  );
}

function DeleteAccountDialog({ email }: { email: string }) {
  const t = useTranslations("AccountData");
  const [typed, setTyped] = useState("");
  const [failure, setFailure] = useState<
    Exclude<DeleteAccountResult, { ok: true }> | "failed" | null
  >(null);
  const [pending, startTransition] = useTransition();
  const matches = typed.trim().toLowerCase() === email.trim().toLowerCase();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    startTransition(async () => {
      try {
        const result = await deleteAccountAction(typed);
        // Une navigation complète : rien de l'ancien compte ne reste affiché.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (result.ok) window.location.assign("/");
        else setFailure(result);
      } catch {
        setFailure("failed");
      }
    });
  }

  return (
    <Dialog
      onOpenChange={() => {
        setTyped("");
        setFailure(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="destructive">{t("delete")}</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("confirmTitle")}</DialogTitle>
            <DialogDescription>{t("confirmIntro")}</DialogDescription>
          </DialogHeader>
          <ul className="list-inside list-disc space-y-1 text-sm">
            <li>{t("erased")}</li>
            <li>{t("kept")}</li>
          </ul>
          <label className="block space-y-1 text-sm">
            <span>{t("typeEmail", { email })}</span>
            <Input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              disabled={pending}
            />
          </label>
          {failure && (
            <div
              role="alert"
              className="space-y-1 rounded-md border border-red-400/40 bg-red-950/40 px-3 py-2 text-sm text-red-200"
            >
              {failure === "failed" ? (
                <p>{t("failed")}</p>
              ) : failure.reason === "blocked" ? (
                failure.blockers.map((blocker) => (
                  <p key={blocker.kind + ("name" in blocker ? blocker.name : "")}>
                    {blocker.kind === "orders"
                      ? t("blockedOrders", { count: blocker.count })
                      : t("blockedOrganization", { name: blocker.name })}
                  </p>
                ))
              ) : (
                <p>{t(failure.reason)}</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button
              type="submit"
              variant="destructive"
              disabled={!matches || pending}
            >
              {pending ? t("deleting") : t("deleteForever")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
