"use client";

import { BusFront, Info, MapPin, Ticket } from "lucide-react";
import { Link } from "@/i18n/link";

import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { useLang } from "@/i18n/lang-context";
import { mapCopy } from "@/i18n/copy/map";

/** The pages every width links to. */
const PAGE_TABS = [
  {
    page: "linies",
    href: "/linies",
    icon: BusFront,
  },
  {
    page: "parades",
    href: "/parades",
    icon: MapPin,
  },
] as const;

/**
 * Pages only the desktop bar has the width for. On a phone they are reached from
 * the settings panel.
 */
const INFO_TABS = [
  {
    page: "tarifes",
    href: "/tarifes",
    icon: Ticket,
  },
  {
    page: "informacio",
    href: "/informacio",
    icon: Info,
  },
] as const;

/**
 * The way out to the site's pages: the last card in the floating column, 48px
 * tall like the map's buttons so it shares their bottom line. From `lg` it is as
 * wide as the search card above it; on a phone it is only as wide as its two
 * links, so the map shows around it.
 *
 * Every entry is a link and not a button, because these are the crawlable links
 * out of `/`. Both widths are one element switched by media query for the same
 * reason the tools card is: a JS branch would paint the phone's card on a
 * desktop window until hydration settles.
 */
const MapNav = ({ className }: { className?: string }) => {
  const isDesktop = useIsDesktop();
  const t = mapCopy[useLang()].nav;
  const tabCopy = { ...t.pages, ...t.info };
  return (
    <nav
      aria-label={t.label}
      className={cn(
        "bg-card flex h-12 shrink-0 items-stretch overflow-hidden rounded-xl border shadow-lg",
        className,
      )}
    >
      {[...PAGE_TABS, ...INFO_TABS].map((tab) => (
        <Link
          key={tab.page}
          href={tab.href}
          title={tabCopy[tab.page].title}
          onClick={() =>
            track("content page opened", {
              page: tab.page,
              source: isDesktop ? "tools" : "nav",
            })
          }
          // From `lg`, sized to their labels and then the spare width shared out
          // evenly: equal quarters leave "informació" 6px from the bar's edge and
          // "línies" swimming in space.
          className={cn(
            "flex flex-auto items-center justify-center gap-2 px-3.5 text-sm font-medium lg:px-2",
            "hover:bg-accent transition-colors",
            "focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none focus-visible:ring-inset",
            tab.page === "parades" && "border-l lg:border-l-0",
            (tab.page === "tarifes" || tab.page === "informacio") &&
              "hidden lg:flex",
          )}
        >
          <tab.icon className="size-4 shrink-0" aria-hidden="true" />
          {tabCopy[tab.page].label}
        </Link>
      ))}
    </nav>
  );
};

export default MapNav;
