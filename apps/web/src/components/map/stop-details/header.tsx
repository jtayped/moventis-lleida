import { RefreshCw, Route, X } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import CountdownTimer from "@/components/ui/countdown";
import { Skeleton } from "@/components/ui/skeleton";
import LastUpdated from "@/components/map/stop-details/last-updated";
import type { Line } from "@moventis/shared";
import { Badge } from "@/components/ui/badge";
import { getContrastTextColor } from "@/lib/contrast";
import PreferidaToggle from "@/components/map/stop-details/preferida-toggle";
import { track } from "@/lib/analytics";
import { useBusFinder } from "@/context/buses";
import { useDirections } from "@/context/directions";
import { DIRECTIONS_ENABLED } from "@/lib/features";
import { cn } from "@/lib/utils";
import type { StopDetailsVariant } from "@/components/map/stop-details/shell";
import { useLang } from "@/i18n/lang-context";
import { stopDetailsCopy } from "@/i18n/copy/stop-details";

interface StopDetailsHeaderProps {
  externalId: string;
  name: string;
  position: { lat: number; lng: number };
  lines: Pick<Line, "code" | "color">[];
  /** Soonest arrival per line code. A line absent from it has none due. */
  nextByLine: Map<string, Date>;
  /** How fresh the times are, and the way to ask again. The sheet scrolls this
   *  with the timetable instead of pinning it, so only the panel draws it here. */
  freshness: FreshnessProps;
  variant: StopDetailsVariant;
}

interface FreshnessProps {
  dataUpdatedAt: number | null;
  /** The live times are still loading, and `nextByLine` is the timetable's. */
  awaitingLive: boolean;
  isFetching: boolean;
  refetch: () => void;
}

export const RefreshButton = ({
  isFetching,
  refetch,
  className,
}: Pick<FreshnessProps, "isFetching" | "refetch"> & { className?: string }) => {
  const t = stopDetailsCopy[useLang()].header;
  return (
    <Button
      onClick={() => {
        track("stop refreshed");
        refetch();
      }}
      variant="ghost"
      size="icon"
      className={cn("text-muted-foreground hover:text-foreground", className)}
      aria-label={t.refresh}
      disabled={isFetching}
    >
      <RefreshCw
        className={cn("size-5", isFetching && "animate-spin")}
        aria-hidden
      />
    </Button>
  );
};

/**
 * Directions to this stop, as the same route glyph the map's own directions
 * button wears, so the two read as one action. The stop closes as directions open: on a phone the
 * sheet would otherwise sit over the panel, and the stop is not lost — it is
 * the destination now. `requestCloseStop` is the same path Escape takes, so it
 * works from the sheet without arming anything first.
 */
const DirectionsButton = ({
  externalId,
  name,
  position,
}: {
  externalId: string;
  name: string;
  position: { lat: number; lng: number };
}) => {
  const { open } = useDirections();
  const { requestCloseStop } = useBusFinder();
  const t = stopDetailsCopy[useLang()].header;
  return (
    <Button
      variant="ghost"
      size="icon"
      className="text-muted-foreground hover:text-foreground"
      aria-label={t.directions}
      title={t.directions}
      onClick={() => {
        open({ to: { kind: "stop", externalId, name, ...position } }, "stop");
        requestCloseStop();
      }}
    >
      <Route size={20} aria-hidden />
    </Button>
  );
};

const CloseButton = () => {
  const { requestCloseStop } = useBusFinder();
  const t = stopDetailsCopy[useLang()].header;
  return (
    <Button
      onClick={requestCloseStop}
      variant="ghost"
      size="icon"
      aria-label={t.close}
    >
      <X className="h-4 w-4" />
    </Button>
  );
};

export const StopDetailsHeader = ({
  externalId,
  name,
  position,
  lines,
  nextByLine,
  freshness,
  variant,
}: StopDetailsHeaderProps) => {
  const t = stopDetailsCopy[useLang()].header;
  // Soonest first, so the bus you are about to miss is the one you do not have
  // to scroll for. Lines with nothing due sink to the end rather than dropping
  // out — "line 7 serves this stop and has no bus" is worth knowing, and a row
  // whose membership changed every refresh would be unreadable.
  const ordered = useMemo(
    () =>
      [...lines].sort((a, b) => {
        const ta = nextByLine.get(a.code)?.getTime();
        const tb = nextByLine.get(b.code)?.getTime();
        if (ta === undefined) return tb === undefined ? 0 : 1;
        if (tb === undefined) return -1;
        return ta - tb;
      }),
    [lines, nextByLine],
  );

  const isSheet = variant === "sheet";
  const strip = (
    // `li`s, not badges loose inside a list — a screen reader reading an `ol`
    // with no list items announces a list of nothing.
    <ul
      className={
        isSheet ? "flex gap-1 px-4 pt-1.5 pb-2.5" : "flex flex-wrap gap-1"
      }
      aria-label={t.lines}
    >
      {ordered.map((l) => {
        const next = nextByLine.get(l.code);
        return (
          <li
            key={l.code}
            className={cn(
              "bg-muted/60 flex items-center rounded-md py-0.5",
              // The sheet's strip is one row at any width: the pills split it
              // evenly, with the time under the badge so that they look the same
              // at a stop with one line and at one with ten. The panel has the
              // room to wrap.
              isSheet
                ? "max-w-14 min-w-0 flex-1 flex-col"
                : "shrink-0 gap-1 pr-1 pl-0.5",
            )}
          >
            {/* Both halves are a fixed width, so every pill is the same width
                whatever it holds. Without it the row twitches every second as a
                countdown loses a digit, and again on each refresh as the order
                changes — motion that catches the eye and means nothing. The time
                box fits its longest compact form, "1h30". */}
            <Badge
              className="w-6 px-0 py-0 text-[11px]"
              style={{
                backgroundColor: l.color,
                color: getContrastTextColor(l.color),
              }}
              aria-label={t.line(l.code)}
            >
              {l.code}
            </Badge>
            {/* `CountdownTimer` so the one that matters — the bus inside ten
                minutes — counts down in seconds, and anything further out stays
                a flat "24m". */}
            <span className="w-9 text-center text-[11px] font-semibold tabular-nums">
              {freshness.awaitingLive ? (
                <Skeleton
                  aria-hidden
                  className="bg-foreground/15 mx-auto h-3 w-7 motion-reduce:animate-none"
                />
              ) : next ? (
                <CountdownTimer targetDate={next} compact />
              ) : (
                <span className="text-muted-foreground font-normal">—</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
  const directions = DIRECTIONS_ENABLED && (
    <DirectionsButton externalId={externalId} name={name} position={position} />
  );

  // Everything here stays on screen at every height the sheet rests at, and the
  // smallest one shows nothing else: `PEEK_CONTENT_PX` is this at its tallest.
  if (isSheet) {
    return (
      // The times fade out as they scroll under the header. The fade is as tall as
      // the blank space the list starts with, so it covers nothing at rest.
      <div className="after:from-background relative after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:z-10 after:h-4 after:bg-gradient-to-b after:to-transparent">
        <div className="flex min-h-11 items-center gap-1 pr-2 pl-4">
          <h2 className="line-clamp-2 min-w-0 flex-1 text-[17px] leading-5 font-bold">
            {name}
          </h2>
          {directions}
          <PreferidaToggle externalId={externalId} />
          <CloseButton />
        </div>
        {strip}
      </div>
    );
  }

  return (
    <div className="flex items-start justify-between gap-2">
      {/* `min-w-0` or the line strip sizes to its content and pushes the buttons
          off instead of wrapping inside its own width. */}
      <div className="min-w-0 flex-1">
        {strip}
        <h2 className="mt-2 text-xl font-bold">{name}</h2>
        <LastUpdated
          timestamp={freshness.dataUpdatedAt}
          awaitingLive={freshness.awaitingLive}
        />
      </div>
      <div className="flex items-center gap-1">
        {directions}
        <PreferidaToggle externalId={externalId} />
        <RefreshButton
          isFetching={freshness.isFetching}
          refetch={freshness.refetch}
        />
        <CloseButton />
      </div>
    </div>
  );
};

export default StopDetailsHeader;
