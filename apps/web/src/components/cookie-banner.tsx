"use client";

import { Star } from "lucide-react";
import { Link } from "@/i18n/link";
import { Button } from "@/components/ui/button";
import { useCookieConsent } from "@/hooks/use-cookie-consent";
import { cn } from "@/lib/utils";
import { useLang } from "@/i18n/lang-context";
import { mapCopy } from "@/i18n/copy/map";

/**
 * Anchored above the map's own bottom row (`h-12` buttons inside `p-4`, `md:p-6`)
 * rather than over it, so the notice never covers "ubicació" — and, below `lg`,
 * above the bottom navigation under that. `--nav-height` is `0px` from `lg`, so
 * the two offsets here are right in both layouts without a third breakpoint.
 *
 * Which corner it takes follows which one is free. From `md` that is the left,
 * because "ubicació" holds the right. From `lg` it swaps back: the whole left
 * edge is the floating column, down to the "línies" button under it.
 *
 * `z-20` clears the map's overlays at `z-10` and stays under the drawer at `z-50`
 * — an open stop should not have a banner floating on top of it.
 */
const ANCHOR =
  "fixed z-20 bottom-[calc(var(--nav-height)+5rem)] md:bottom-[calc(var(--nav-height)+6rem)]";

/**
 * The storage notice, shown once and never again.
 *
 * Deliberately not a modal. Nothing here is withheld pending an answer — the one
 * feature it governs is exempt from needing consent in the first place (see
 * `use-cookie-consent.ts`) — so blocking the map behind it would be theatre, and
 * would block it for the far larger group who came to catch a bus.
 *
 * Once answered this renders nothing. The way back to the choice is the settings
 * panel's "privadesa i dades" section, reachable from the header — a permanent
 * floating link over the map cost every visitor screen space to serve the few who
 * ever change their mind.
 */
const CookieBanner = () => {
  const { status, hydrated, accept, decline } = useCookieConsent();
  const t = mapCopy[useLang()];

  // Answered is answered, either way. Revisiting the choice happens in the
  // settings panel now, so there is nothing left for this to render.
  if (status !== "unset") return null;

  return (
    <section
      aria-label={t.cookieBanner.label}
      // It is in every page's HTML, and must not become the search snippet.
      data-nosnippet
      className={cn(
        ANCHOR,
        "bg-card text-card-foreground inset-x-4 flex gap-3 rounded-xl border p-4 shadow-lg md:right-auto md:left-6 md:w-sm lg:right-6 lg:left-auto",
        // Until localStorage is read, the script in `layout.tsx` is what knows
        // that this device has already answered.
        !hydrated && "in-data-consent-answered:hidden",
      )}
    >
      {/* The same amber chip the line strip uses for the saved stops, because
          this notice is about exactly one thing and that is the thing. */}
      <span
        aria-hidden="true"
        className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm bg-amber-400 text-zinc-900"
      >
        <Star size={12} className="fill-current" />
      </span>

      <div className="min-w-0 space-y-3">
        <p className="text-muted-foreground text-sm leading-relaxed">
          {t.cookieBanner.text}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={accept} aria-label={t.consent.acceptLabel}>
            {t.consent.accept}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={decline}
            aria-label={t.consent.declineLabel}
          >
            {t.consent.decline}
          </Button>
          <Link
            href="/privadesa"
            className="text-muted-foreground hover:text-foreground ml-auto text-xs underline underline-offset-4 transition-colors"
          >
            {t.consent.more}
          </Link>
        </div>
      </div>
    </section>
  );
};

export default CookieBanner;
