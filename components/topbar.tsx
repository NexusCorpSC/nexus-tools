import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { MagnifyingGlassIcon } from "@heroicons/react/20/solid";
import { ShoppingCartIcon } from "@heroicons/react/24/outline";
import { ArrowLeftEndOnRectangleIcon } from "@heroicons/react/16/solid";
import db from "@/lib/db";
import { ObjectId } from "bson";
import Image from "next/image";
import Link from "next/link";
import { ScratchPadPanel } from "@/components/scratch-pad-panel";
import { ChatPanel } from "@/components/chat/chat-panel";
import { CategoryNav, MobileNav } from "@/components/nav/main-nav";
import { getTranslations } from "next-intl/server";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { countFriendsPlaying } from "@/lib/friends";
import { getMyBadge } from "@/lib/gamification";
import { countCartItems } from "@/lib/cart";
import { countUnseenInvitations } from "@/lib/shares";
import { InvitationsBell } from "@/components/invitations-bell";
import { RequestsBell } from "@/components/requests-bell";
import { countUnseenNotices } from "@/lib/player-requests";
import { JobBoardBell } from "@/components/job-board-bell";
import { jobBellState } from "@/lib/job-board";

const userNavigation = [
  { name: "myProfile", href: "/profile" },
  { name: "myContributions", href: "/contributions" },
  { name: "settings", href: "/settings" },
] as const;

async function signOut() {
  "use server";

  await auth.api.signOut({
    headers: await headers(),
  });
}

const iconButton =
  "relative flex size-10 shrink-0 items-center justify-center rounded-full border border-nexus-accent/20 bg-nexus-panel/60 text-nexus-accent hover:border-nexus-accent/40 hover:text-nexus-bright focus:outline-hidden focus-visible:ring-2 focus-visible:ring-nexus-accent/60";

/**
 * One row: the logo (the way home), the menu's four categories, then what is
 * the reader's own. On a phone the categories fold into a drawer.
 *
 * No `backdrop-filter` on the header: it would make the header the containing
 * block of the menu's fixed backdrop, which would then no longer cover the
 * page.
 */
export default async function Topbar({ season }: { season: boolean }) {
  const t = await getTranslations("TopBar");
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  const user = session?.user
    ? await db
        .db()
        .collection<{
          _id: ObjectId;
          name: string;
          avatar: string;
          email: string;
        }>("users")
        .findOne({ _id: new ObjectId(session?.user?.id) })
    : null;

  const [friendsPlaying, badge, cartCount, unseenInvitations, unseenRequests, jobBell] =
    user
      ? await Promise.all([
          countFriendsPlaying(user._id),
          getMyBadge(user._id),
          countCartItems(user._id),
          countUnseenInvitations(String(user._id)),
          countUnseenNotices(user._id),
          jobBellState(user._id),
        ])
      : [0, null, 0, 0, 0, { unseen: 0, inOrg: false }];

  return (
    <header className="relative z-40 border-b border-nexus-accent/15 bg-gray-800">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-3 sm:px-4 lg:px-8">
        <Link
          href="/"
          aria-label={t("home")}
          className={`mr-1 flex shrink-0 items-center gap-2.5 rounded-lg p-1.5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-nexus-accent/60 lg:mr-4 ${season ? "season-tab" : ""}`}
        >
          <Image
            alt=""
            src={season ? "/season/logo.png" : "/nexus_logo_square.png"}
            className={season ? "size-10" : "size-8"}
            width={season ? 40 : 32}
            height={season ? 40 : 32}
          />
          <span className="season-display font-bold text-nexus-ink md:hidden xl:inline">
            Nexus Tools
          </span>
        </Link>

        <CategoryNav friendsPlaying={friendsPlaying} />

        <div className="flex-1" />

        <div className="hidden w-52 shrink-0 xl:block 2xl:w-64">
          <label htmlFor="search" className="sr-only">
            {t("search")}
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
              <MagnifyingGlassIcon
                aria-hidden="true"
                className="h-5 w-5 text-nexus-accent/75"
              />
            </div>
            <input
              id="search"
              name="search"
              type="search"
              placeholder={t("search")}
              className="block w-full rounded-lg border border-nexus-accent/20 bg-nexus-panel/60 py-1.5 pr-3 pl-10 text-nexus-bright placeholder:text-nexus-accent/45 focus:border-nexus-accent/50 focus:bg-nexus-panel/80 focus:ring-0 focus:placeholder:text-nexus-accent/60 sm:text-sm/6"
            />
          </div>
        </div>

        {user ? (
          <>
            {friendsPlaying > 0 ? (
              <Link
                href="/profile#amis"
                className="hidden h-9 shrink-0 items-center gap-2 rounded-full bg-emerald-300/12 px-3 text-sm font-medium text-emerald-300 hover:bg-emerald-300/20 2xl:flex"
              >
                <span className="size-2 rounded-full bg-emerald-300" />
                {t("friendsPlaying", { count: friendsPlaying })}
              </Link>
            ) : null}

            {badge ? (
              <Link
                href="/contributions"
                aria-label={t("contribBadge", badge)}
                className="hidden h-9 shrink-0 items-center rounded-full border border-[#F5C46B]/45 px-3 font-mono text-xs font-bold text-[#F7D68F] hover:border-[#F5C46B]/70 lg:flex"
              >
                N{badge.level} · {badge.points}
              </Link>
            ) : null}

            <Link
              href="/shopping/cart"
              aria-label={t("cart", { count: cartCount })}
              className={iconButton}
            >
              <ShoppingCartIcon aria-hidden="true" className="size-5.5" />
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-nexus-bright px-1 text-xs font-bold text-nexus-abyss">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </Link>

            {/* Nexus Chat, in a side panel that stays open across pages */}
            <ChatPanel />

            {/* Scratch pad, opens a side panel from the right */}
            <ScratchPadPanel />

            {/* La barre est pleine sous 1600 px : la cloche n'y vient qu'avec du neuf,
                le tableau reste dans le menu Économie. */}
            <RequestsBell
              initialUnseen={unseenRequests}
              className={
                unseenRequests > 0 ? iconButton : `${iconButton} max-[1600px]:hidden`
              }
            />

            {/* Le Job Board des orgas : seulement pour un membre d'orga, et comme
                les demandes, sous 1600 px seulement avec du neuf. */}
            {(jobBell.inOrg || jobBell.unseen > 0) && (
              <JobBoardBell
                initialUnseen={jobBell.unseen}
                className={
                  jobBell.unseen > 0 ? iconButton : `${iconButton} max-[1600px]:hidden`
                }
              />
            )}

            <InvitationsBell
              initialUnseen={unseenInvitations}
              className={iconButton}
            />

            <Menu as="div" className="relative hidden shrink-0 md:block">
              <MenuButton className="relative flex rounded-full border border-nexus-accent/20 bg-nexus-panel/60 text-sm text-nexus-bright focus:outline-hidden focus-visible:ring-2 focus-visible:ring-nexus-accent/60">
                <span className="absolute -inset-1.5" />
                <span className="sr-only">{t("openUserMenu")}</span>
                <Image
                  alt=""
                  src={user.avatar ?? "/avatar_empty.png"}
                  className="size-9 rounded-full"
                  width={50}
                  height={50}
                />
              </MenuButton>
              <MenuItems
                transition
                className="absolute right-0 z-50 mt-2 w-52 origin-top-right rounded-lg border border-nexus-accent/20 bg-nexus-panel/95 py-1 shadow-xl shadow-black/20 ring-1 ring-nexus-accent/10 backdrop-blur-md transition focus:outline-hidden data-closed:scale-95 data-closed:transform data-closed:opacity-0 data-enter:duration-100 data-enter:ease-out data-leave:duration-75 data-leave:ease-in"
              >
                {userNavigation.map((item) => (
                  <MenuItem key={item.name}>
                    <Link
                      href={item.href}
                      className="block px-4 py-2.5 text-sm text-nexus-accent/80 data-focus:bg-nexus-accent/15 data-focus:text-nexus-bright"
                    >
                      {t(`nav.${item.name}`)}
                    </Link>
                  </MenuItem>
                ))}
                <form action={signOut}>
                  <MenuItem>
                    <button
                      type="submit"
                      className="block w-full px-4 py-2.5 text-left text-sm text-nexus-accent/80 data-focus:bg-nexus-accent/15 data-focus:text-nexus-bright"
                    >
                      {t("nav.signOut")}
                    </button>
                  </MenuItem>
                </form>
              </MenuItems>
            </Menu>
          </>
        ) : (
          <Link
            href="/login"
            className={`${iconButton} max-md:hidden`}
            aria-label={t("nav.signIn")}
          >
            <ArrowLeftEndOnRectangleIcon
              aria-hidden="true"
              className="size-5.5"
            />
          </Link>
        )}

        <MobileNav
          friendsPlaying={friendsPlaying}
          account={
            user
              ? {
                  name: user.name,
                  email: user.email,
                  avatar: user.avatar ?? null,
                }
              : null
          }
          signOut={signOut}
        />
      </div>
    </header>
  );
}
