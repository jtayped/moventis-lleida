import { RefreshCw, Route, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import CountdownTimer from "@/components/ui/countdown";
import { Skeleton } from "@/components/ui/skeleton";
import { LiveDot } from "@/components/map/stop-details/time-source-badge";
import LastUpdated from "@/components/map/stop-details/last-updated";
import type { Line } from "@moventis/shared";
import { Badge } from "@/components/ui/badge";
import { getContrastTextColor } from "@/lib/contrast";
import PreferidaToggle from "@/components/map/stop-details/preferida-toggle";
import { track } from "@/lib/analytics";
import { useBusFinder } from "@/context/buses";
import { useDirections } from "@/context/directions";
import { DIRECTIONS_ENABLED } from "@/lib/features";
import { DrawerClose } from "@/components/ui/drawer";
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
  dataUpdatedAt: number | null;
  /** The live times are still loading, and `nextByLine` is the timetable's. */
  awaitingLive: boolean;
  isFetching: boolean;
  refetch: () => void;
  variant: StopDetailsVariant;
}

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

/**
 * Two closes, because there are two containers.
 *
 * In the sheet, `requestCloseStop` has to land on *pointer down*: the drawer is
 * `dismissible={false}` so a drag cannot throw the stop away, and vaul refuses
 * every close that arrives through `onOpenChange` — `DrawerClose`'s included —
 * until that flag has flipped. Committing it a render before the click is what
 * makes the X work at all. `onKeyDown` is the same arming for Enter and Space.
 *
 * The panel has no vaul in it and nothing to arm, so it closes on click like any
 * other button. Wrapping it in `DrawerClose` there would not merely be redundant:
 * that is a Radix dialog part, and outside a `Drawer` root it throws.
 */
const CloseButton = ({ variant }: { variant: StopDetailsVariant }) => {
  const { requestCloseStop } = useBusFinder();
  const t = stopDetailsCopy[useLang()].header;

  if (variant === "panel") {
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
  }

  return (
    <DrawerClose asChild>
      <Button
        onPointerDown={requestCloseStop}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") requestCloseStop();
        }}
        variant="ghost"
        size="icon"
        aria-label={t.close}
      >
        <X className="h-4 w-4" />
      </Button>
    </DrawerClose>
  );
};

export const StopDetailsHeader = ({
  externalId,
  name,
  position,
  lines,
  nextByLine,
  dataUpdatedAt,
  awaitingLive,
  isFetching,
  refetch,
  variant,
}: StopDetailsHeaderProps) => {
  const copy = stopDetailsCopy[useLang()];
  const t = copy.header;
  // Screen readers announce a change inside a status element, not the text it
  // mounts with, so it starts empty.
  const [announcement, setAnnouncement] = useState("");
  const loadStatus = awaitingLive
    ? t.awaitingLive
    : dataUpdatedAt
      ? copy.lastUpdated
      : "";
  useEffect(() => setAnnouncement(loadStatus), [loadStatus]);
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

  return (
    <div className="flex items-start justify-between gap-2">
      {/* `min-w-0` or the line strip sizes to its content and pushes the
          buttons off instead of scrolling inside its own width. */}
      <div className="min-w-0 flex-1">
        {/* `li`s, not badges loose inside a list — a screen reader reading an
            `ol` with no list items announces a list of nothing. */}
        <ul className="flex flex-wrap gap-1" aria-label={t.lines}>
          {ordered.map((l) => {
            const next = nextByLine.get(l.code);
            return (
              <li
                key={l.code}
                className="bg-muted/60 flex shrink-0 items-center gap-1 rounded-md py-0.5 pr-1 pl-0.5"
              >
                {/* Both halves are a fixed width, so every pill is the same
                    width whatever it holds. Without it the row twitches every
                    second as a countdown loses a digit, and again on each
                    refresh as the order changes — motion that catches the eye
                    and means nothing. The time box fits its longest compact
                    form, "1h30". */}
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
                {/* `CountdownTimer` so the one that matters — the bus inside
                    ten minutes — counts down in seconds, and anything further
                    out stays a flat "24m". */}
                <span className="w-9 text-center text-[11px] font-semibold tabular-nums">
                  {awaitingLive ? (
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
        <h2 className="mt-2 text-xl font-bold">{name}</h2>
        <span role="status" className="sr-only">
          {announcement}
        </span>
        {awaitingLive ? (
          <span className="text-muted-foreground flex min-h-6 items-center gap-1.5 text-[11px]">
            <LiveDot />
            {t.awaitingLive}
          </span>
        ) : (
          <LastUpdated timestamp={dataUpdatedAt} />
        )}
      </div>
      <div className="flex items-center gap-1">
        {DIRECTIONS_ENABLED && (
          <DirectionsButton
            externalId={externalId}
            name={name}
            position={position}
          />
        )}
        <PreferidaToggle externalId={externalId} />
        <Button
          onClick={() => {
            track("stop refreshed");
            refetch();
          }}
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          aria-label={t.refresh}
          disabled={isFetching}
        >
          <RefreshCw size={20} className={isFetching ? "animate-spin" : ""} />
        </Button>
        <CloseButton variant={variant} />
      </div>
    </div>
  );
};

export default StopDetailsHeader;
