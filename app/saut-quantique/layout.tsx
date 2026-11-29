import { ClientMessages } from "@/i18n/client-messages";

/** Les traductions des composants client de cette partie du site. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ClientMessages section="saut-quantique">{children}</ClientMessages>;
}
