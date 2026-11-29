import { auth } from "@/lib/auth";
import { ClientMessages } from "@/i18n/client-messages";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export default async function Layout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  return <ClientMessages section="(auth)">{children}</ClientMessages>;
}
