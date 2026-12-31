"use client";

import { authClient } from "@/lib/auth-client";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/**
 * Où revenir après la connexion : un chemin du site, jamais une autre origine.
 */
function safeCallbackUrl(value: string | null): string {
  const base = "http://nexus.invalid";
  // Lue comme le navigateur la lira : `//` et `/\\` mènent à un autre site.
  const url = value?.startsWith("/") ? URL.parse(value, base) : null;
  // Rendue telle quelle : `/.//` deviendrait `//` une fois normalisée.
  return value && url?.origin === base ? value : "/";
}

export default function Login() {
  const t = useTranslations("Login");
  const sParams = useSearchParams();
  const callbackUrl = safeCallbackUrl(sParams.get("callbackUrl"));
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [emailSent, setEmailSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const router = useRouter();

  // Venue d'un assistant (connexion OAuth du serveur MCP) : la page porte la
  // requête signée d'autorisation, que le plugin client joint à la connexion.
  const oauthQuery = sParams.has("sig") ? sParams.toString() : null;

  /**
   * Après une connexion lancée par une autorisation OAuth, better-auth répond
   * par la suite de l'autorisation (`{ redirect, url }`) : le consentement, ou
   * directement l'assistant si le joueur l'a déjà autorisé.
   */
  function continueAfterSignIn(data: unknown) {
    const next = data as { redirect?: boolean; url?: string } | null;
    if (oauthQuery && next?.redirect && next.url) {
      window.location.assign(next.url);
    } else {
      goBack();
    }
  }

  function goBack() {
    // La connexion de Nexus App finit par une redirection vers l'application,
    // hors du site : une navigation complète, que le routeur ne ferait pas.
    if (callbackUrl.startsWith("/desktop/")) {
      window.location.assign(callbackUrl);
    } else {
      router.push(callbackUrl);
    }
  }

  /** Vrai si le code est parti. */
  async function sendCode(): Promise<boolean> {
    setError(null);
    setNotice(null);
    const { error } = await authClient.emailOtp.sendVerificationOtp({
      email,
      type: "sign-in",
    });
    if (error) setError(t("sendFailed"));
    return !error;
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col space-y-4 rounded-2xl border border-nexus-accent/20 bg-nexus-panel/70 p-8 shadow-xl shadow-black/20 backdrop-blur-sm">
        <h1 className="mb-6 text-center text-2xl font-bold text-nexus-bright">
          {t("title")}
        </h1>
        {error && (
          <p
            role="alert"
            className="rounded-md border border-red-400/40 bg-red-950/40 px-3 py-2 text-sm text-red-200"
          >
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-nexus-accent">
            {notice}
          </p>
        )}
        {emailSent ? (
          <form
            className="space-y-4"
            action={async () => {
              setError(null);
              setNotice(null);
              const { data, error } = await authClient.signIn.emailOtp({
                email,
                otp: code,
              });

              if (error) setError(t("badCode"));
              else continueAfterSignIn(data);
            }}
          >
            <div>
              <label
                htmlFor="email"
                className="block text-sm font-medium text-nexus-accent/80"
              >
                {t("email")}
              </label>
              <input
                type="email"
                id="email"
                autoComplete="email"
                name="email"
                className="mt-1 block w-full rounded-md border border-nexus-accent/25 bg-nexus-shade-21/70 px-3 py-2 text-nexus-bright shadow-xs placeholder:text-nexus-accent/45 focus:border-nexus-accent/45 focus:outline-hidden focus:ring-nexus-accent/50 sm:text-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div>
              <label
                htmlFor="otp"
                className="block text-sm font-medium text-nexus-accent/80"
              >
                {t("code")}
              </label>
              <input
                type="text"
                id="otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                name="otp"
                className="mt-1 block w-full rounded-md border border-nexus-accent/25 bg-nexus-shade-21/70 px-3 py-2 text-nexus-bright shadow-xs placeholder:text-nexus-accent/45 focus:border-nexus-accent/45 focus:outline-hidden focus:ring-nexus-accent/50 sm:text-sm"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
            </div>

            <div className="mt-2 text-xs text-nexus-accent/75">
              <p>
                {t("privacy")}
              </p>
            </div>

            <Button type="submit">{t("submitCode")}</Button>

            <Button
              type="button"
              variant="ghost"
              onClick={async () => {
                if (await sendCode()) setNotice(t("resent"));
              }}
            >
              {t("resend")}
            </Button>
          </form>
        ) : (
          <form
            className="space-y-4"
            action={async () => {
              if (await sendCode()) setEmailSent(true);
            }}
          >
            <div>
              <label
                htmlFor="email"
                className="block text-sm font-medium text-nexus-accent/80"
              >
                {t("email")}
              </label>
              <input
                type="email"
                id="email"
                autoComplete="email"
                name="email"
                className="mt-1 block w-full rounded-md border border-nexus-accent/25 bg-nexus-shade-21/70 px-3 py-2 text-nexus-bright shadow-xs placeholder:text-nexus-accent/45 focus:border-nexus-accent/45 focus:outline-hidden focus:ring-nexus-accent/50 sm:text-sm"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="mt-2 text-xs text-nexus-accent/75">
              <p>
                {t("privacy")}
              </p>
            </div>

            <Button type="submit" className="w-full">
              {t("sendCode")}
            </Button>
          </form>
        )}

        <Button
          className="w-full"
          onClick={async () => {
            await authClient.signIn.social({
              provider: "discord",
              // Discord ramène sur le site sans la suite de l'autorisation :
              // on repasse alors par l'écran de consentement, qui la reprend.
              callbackURL: oauthQuery
                ? `/oauth/consent?${oauthQuery}`
                : callbackUrl,
            });
          }}
        >
          {t("discord")}
        </Button>

        <Button
          className="w-full"
          onClick={async () => {
            setError(null);
            // Rendue, l'erreur couvre aussi l'abandon et l'absence de clé, où
            // `onError` n'est pas appelé.
            const { error } = await authClient.signIn.passkey({
              fetchOptions: {
                onSuccess(ctx) {
                  continueAfterSignIn(ctx.data);
                },
              },
            });
            if (error) setError(t("failed"));
          }}
        >
          {t("passkey")}
        </Button>
      </div>
    </div>
  );
}
