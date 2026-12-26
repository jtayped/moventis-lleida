import {
  ChevronDown,
  Layers,
  Loader2,
  MapPinOff,
  Radar,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { MAX_PREDICTED_LINES } from "@/lib/live-buses";
import { cn } from "@/lib/utils";
import { LiveDot } from "@/components/map/stop-details/time-source-badge";
import { useLang } from "@/i18n/lang-context";
import {
  stopDetailsCopy,
  type StopDetailsCopy,
} from "@/i18n/copy/stop-details";

export type LiveBusStatusValue =
  "idle" | "loading" | "done" | "error" | "skipped";

export interface LiveBusSummary {
  status: LiveBusStatusValue;
  /** Buses drawn for the lines that serve this stop. */
  count: number;
  /**
   * How many of those sit in a bracket wider than two adjacent stops — their
   * marker is a point estimate inside that bracket, not a fix. The hints say so
   * rather than let every marker read as equally precise.
   */
  approximateCount: number;
}

interface LiveBusMessage {
  /** Missing when there are buses on the map: those get the live dot. */
  icon?: LucideIcon;
  short: string;
  text: string;
  hints: string[];
}

function describe(
  { status, count, approximateCount }: LiveBusSummary,
  t: StopDetailsCopy["liveBus"],
): LiveBusMessage | null {
  switch (status) {
    case "idle":
      return null;
    case "loading":
      return {
        icon: Loader2,
        short: t.short.loading,
        text: t.loading,
        hints: [],
      };
    // Not a failure, and it must not borrow the failure copy: the prediction was
    // never attempted for this stop's lines. Says which lines *are* predicted, so
    // the way out (deselect a line) is in the message rather than in a changelog.
    case "skipped":
      return {
        icon: Layers,
        short: t.short.skipped,
        text: t.skipped,
        hints: [t.skippedHint(MAX_PREDICTED_LINES)],
      };
    case "error":
      return {
        icon: MapPinOff,
        short: t.short.error,
        text: t.error,
        hints: [t.errorHint],
      };
    case "done":
      if (count === 0)
        return {
          icon: Radar,
          short: t.short.none,
          text: t.none,
          hints: [t.noneHint],
        };
      return {
        short: t.short.count(count),
        text: t.count(count),
        // `deduced` is said every time, not only when a position is a loose one:
        // *all* of them are deduced. "en directe al mapa" read as a vehicle
        // reporting its coordinates, which is not something Moventis publishes.
        hints:
          approximateCount > 0
            ? [t.deduced, t.approximate(approximateCount)]
            : [t.deduced],
      };
  }
}

/**
 * Status of the *bus pins on the map* — not of this stop's arrival times.
 *
 * Keeping those two apart is the whole job of this component. It reports on
 * `buses.byLine`, which infers where each bus physically is and draws it on the
 * map; the timetable below is a separate request that keeps working when this
 * one fails. The old copy ("no s'ha pogut localitzar els autobusos", under a
 * crossed-out wifi icon) read as a total outage, so a failure here looked like
 * the arrival times had died too.
 *
 * So every branch names the map explicitly, and the failure branch says outright
 * that the times are unaffected.
 */
export default function LiveBusStatus(props: LiveBusSummary) {
  const message = describe(props, stopDetailsCopy[useLang()].liveBus);
  if (!message) return null;
  const { icon: Icon, text, hints } = message;

  return (
    <div
      className={cn(
        "mt-2 flex items-start gap-2 rounded-lg border px-3 py-1.5 text-sm",
        Icon
          ? "text-muted-foreground border-border bg-muted/40"
          : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
      )}
      aria-live="polite"
    >
      {Icon ? (
        <Icon
          size={16}
          className={cn(
            "mt-0.5 shrink-0",
            props.status === "loading" && "animate-spin",
          )}
        />
      ) : (
        <LiveDot className="mt-1.5 size-2.5" />
      )}
      <span>
        <span className={Icon ? undefined : "font-medium"}>{text}</span>
        {hints.map((hint) => (
          <span key={hint} className="block text-xs opacity-80">
            {hint}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * The same report as a single line, for the sheet, where a box this size costs
 * a whole arrival card. The full wording is one tap away rather than cut: the
 * short form cannot say that the positions are deduced, or that a failure here
 * leaves the arrival times alone.
 *
 * `children` is the right-hand end of the row, or all of it when there is
 * nothing to say about the map.
 */
export function LiveBusStatusLine({
  summary,
  children,
}: {
  /** `null` when the map draws no buses at all. */
  summary: LiveBusSummary | null;
  children: ReactNode;
}) {
  const t = stopDetailsCopy[useLang()].liveBus;
  const [expanded, setExpanded] = useState(false);
  const message = summary && describe(summary, t);
  const Icon = message?.icon;

  return (
    <div className="text-muted-foreground text-xs">
      <div className="flex h-8 items-center gap-2">
        {message && (
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            className="focus-visible:ring-ring/50 flex h-full min-w-0 items-center gap-1.5 rounded-md outline-none focus-visible:ring-[3px]"
          >
            {Icon ? (
              <Icon
                size={12}
                aria-hidden
                className={cn(
                  "shrink-0",
                  summary.status === "loading" && "animate-spin",
                )}
              />
            ) : (
              <LiveDot className="size-2" />
            )}
            <span className="truncate" aria-live="polite">
              {message.short}
            </span>
            <ChevronDown
              size={12}
              aria-hidden
              className={cn(
                "shrink-0 transition-transform",
                expanded && "rotate-180",
              )}
            />
          </button>
        )}
        <div
          className={cn(
            "flex items-center",
            message ? "ml-auto shrink-0" : "flex-1",
          )}
        >
          {children}
        </div>
      </div>
      {message && expanded && (
        <div className="space-y-0.5 pb-2">
          {[message.text, ...message.hints].map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </div>
  );
}
