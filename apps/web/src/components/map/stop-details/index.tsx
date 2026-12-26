import { api } from "@/trpc/react";
import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import StopDetailsSkeleton from "./loading";
import StopDetailsError from "./error";
import StopDetailsHeader, { RefreshButton } from "./header";
import StopScheduleLine from "./line-schedule";
import StopNavigation from "./stop-navigation";
import LastUpdated from "./last-updated";
import LiveBusStatus, {
  LiveBusStatusLine,
  type LiveBusStatusValue,
  type LiveBusSummary,
} from "./live-bus-status";
import ScheduleLegend from "./schedule-legend";
import { useBusFinder, useLiveBuses } from "@/context/buses";
import {
  CheckCheck,
  ArrowRightLeft,
  TriangleAlert,
  Sparkle,
  CalendarDays,
  ChevronRight,
} from "lucide-react";
import { isNewStop, stopPath } from "@/lib/stops";
import { Link } from "@/i18n/link";
import { formatTimeAgo } from "@/lib/time";
import { Button } from "@/components/ui/button";
import {
  soonestByLine,
  type PullCommit,
  type Schedules,
} from "@moventis/shared";
import {
  freshFor,
  isAwaitingAnother,
  STOP_FRESH_MS,
  takeOver,
  TIMETABLE_GRACE_MS,
  timetableWhileWaiting,
} from "@/lib/stop-live";
import { useArrivalDrift, type DriftLookup } from "@/hooks/use-arrival-drift";
import { useDrawerPull } from "@/hooks/use-drawer-pull";
import { useSettings } from "@/hooks/use-settings";
import {
  StopDetailsShell,
  type StopDetailsVariant,
} from "@/components/map/stop-details/shell";
import { useLang } from "@/i18n/lang-context";
import { stopDetailsCopy } from "@/i18n/copy/stop-details";
import { mapCopy } from "@/i18n/copy/map";

const ScheduleGroup = ({
  lines,
  colorMap,
  now,
  getDrift,
  awaitingLive,
  variant,
}: {
  lines: Schedules;
  colorMap: Map<string, string>;
  now: number;
  getDrift: DriftLookup;
  awaitingLive: boolean;
  variant: StopDetailsVariant;
}) => (
  <div className={variant === "panel" ? "divide-border divide-y" : undefined}>
    {lines.map((line) => (
      <StopScheduleLine
        key={line.externalLineId}
        line={line}
        color={colorMap.get(line.lineCode) ?? "#888888"}
        now={now}
        getDrift={getDrift}
        awaitingLive={awaitingLive}
        variant={variant}
      />
    ))}
  </div>
);

/**
 * The screen-reader labels. They live here rather than at the container because
 * the stop name is only known once this query resolves — and Radix warns about a
 * drawer with no title, so they have to render in every branch, including
 * loading, where there is no name yet.
 *
 * In the panel they are plain elements: `DrawerTitle` and `DrawerDescription` are
 * Radix dialog parts and throw outside a `Drawer` root. Nothing is lost — the
 * panel is not a dialog, and the `section` it sits in is labelled by them.
 */
const SrLabels = ({
  name,
  variant,
}: {
  name?: string;
  variant: StopDetailsVariant;
}) => {
  const t = stopDetailsCopy[useLang()];
  const title = name ?? t.srTitle;
  const description = t.srDescription(name);

  if (variant === "panel") {
    return (
      <>
        <h2 className="sr-only">{title}</h2>
        <p className="sr-only">{description}</p>
      </>
    );
  }

  return (
    <>
      <DrawerTitle className="sr-only">{title}</DrawerTitle>
      <DrawerDescription className="sr-only">{description}</DrawerDescription>
    </>
  );
};

/** Something about the times below is not what it should be, and a way to retry. */
const RetryNotice = ({
  children,
  isFetching,
  refetch,
}: {
  children: ReactNode;
  isFetching: boolean;
  refetch: () => void;
}) => {
  const t = stopDetailsCopy[useLang()];
  return (
    <div
      role="status"
      className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
    >
      <TriangleAlert size={14} className="shrink-0" />
      <span className="min-w-0 flex-1">{children}</span>
      <Button
        onClick={() => refetch()}
        variant="ghost"
        size="sm"
        disabled={isFetching}
        className="h-7 shrink-0 px-2 text-xs underline underline-offset-2"
      >
        {t.retry}
      </Button>
    </div>
  );
};

/**
 * How long live times outlast Moventis going quiet. They are absolute instants,
 * so for a couple of minutes a late bus is still better described by them than
 * by the printed timetable; past that the timetable takes over.
 */
const LIVE_MAX_AGE_MS = 2 * 60_000;

/** Memoized: the sheet around it renders on every snap. */
const StopDetails = memo(function StopDetails({
  externalId,
  variant = "sheet",
}: {
  externalId: string;
  variant?: StopDetailsVariant;
}) {
  const {
    selectedRoutes,
    routes,
    isBusLocationEnabled,
    isPreferida,
    stepDrawerSnap,
  } = useBusFinder();
  const { positions: busPositions, statusByLine: lineBusStatus } =
    useLiveBuses();
  const { settings } = useSettings();
  const lang = useLang();
  const t = stopDetailsCopy[lang];

  // Pulling down past the top of the timetable drops the sheet a snap; pulling
  // up past the bottom grows it. The scroller is a Radix viewport, so the
  // gesture needs a handle on it rather than on the event target.
  //
  // The panel has no snaps to step between, so the commit is dropped there and
  // the handlers are never bound (below). The hook still runs unconditionally —
  // it is a hook, and this component renders in both containers.
  const viewportRef = useRef<HTMLDivElement>(null);
  const isSheet = variant === "sheet";
  const pull = useDrawerPull({
    viewportRef,
    onCommit: useCallback(
      (commit: PullCommit) => {
        if (!isSheet) return;
        stepDrawerSnap(commit === "expand" ? 1 : -1);
      },
      [isSheet, stepDrawerSnap],
    ),
  });

  const colorMap = useMemo(
    () => new Map(routes.map((r) => [r.code, r.color])),
    [routes],
  );

  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => getQueryKey(api.stops.get, { externalId }, "query"),
    [externalId],
  );
  // Read while rendering, before the query below subscribes: a pin's request
  // may be in flight, and it is low priority.
  const joined = useMemo(
    () => isAwaitingAnother(queryClient, queryKey),
    [queryClient, queryKey],
  );
  const {
    data: live,
    isLoading,
    isFetching,
    isError,
    isPaused,
    failureCount,
    errorUpdateCount,
    dataUpdatedAt,
    refetch,
  } = api.stops.get.useQuery(
    { externalId },
    {
      // A drawer left open on a bus stop is the whole product. Without this the
      // list only ever shrinks — `now` ticks every 30s and past arrivals are
      // filtered out — until it claims the stop has no schedules at all.
      refetchInterval: 30_000,
      // Nothing to keep fresh while the phone is in a pocket, and a poll can
      // cost a live Moventis request.
      refetchIntervalInBackground: false,
      staleTime: freshFor(STOP_FRESH_MS),
    },
  );
  useEffect(() => {
    if (joined) void takeOver(queryClient, queryKey, refetch);
  }, [joined, queryClient, queryKey, refetch]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // When the board was read, on this browser's clock.
  const boardAt = live ? dataUpdatedAt - live.ageMs : 0;
  // A held board can be long expired when the drawer opens on it, so the first
  // failed attempt counts, not only the last retry.
  const liveExpired =
    (isError || failureCount > 0) && now - boardAt > LIVE_MAX_AGE_MS;
  const timetable = api.stops.getFromTimetable.useQuery(
    { externalId },
    {
      // Alongside the first live request, not after it: Moventis takes seconds
      // to answer, and someone is waiting at the stop.
      enabled: !live || liveExpired,
      refetchInterval: 60_000,
    },
  );
  const details = live && !liveExpired ? live : (timetable.data ?? live);
  const isTimetable = !!details && details !== live;
  // Not failed, only slow. `failureCount` goes back to zero each time a stop
  // with no live times is polled again, so past errors count too. Offline, the
  // request is paused and never fails.
  const awaitingLive =
    !live && !isPaused && failureCount === 0 && errorUpdateCount === 0;

  const [graceOverFor, setGraceOverFor] = useState<string>();
  useEffect(() => {
    const id = setTimeout(
      () => setGraceOverFor(externalId),
      TIMETABLE_GRACE_MS,
    );
    return () => clearTimeout(id);
  }, [externalId]);

  // Fed the unfiltered schedules on purpose: the drift alignment compares each
  // refresh's whole list against the previous one, and handing it the filtered
  // list would make every departed bus read as one that vanished.
  const getDrift = useArrivalDrift({
    stopExternalId: externalId,
    schedules: live?.schedules,
    fetchedAt: live?.fetchedAt,
    enabled: settings.arrivalDrift,
  });

  const filteredSchedules = useMemo(() => {
    if (!details?.schedules) return [];
    if (awaitingLive) return timetableWhileWaiting(details.schedules, now);
    return details.schedules.flatMap((line) => {
      const journeys = line.journeys
        .map((journey) => ({
          ...journey,
          scheduledTimes: journey.scheduledTimes.filter(
            (t) => t.arrivalTime.getTime() > now,
          ),
        }))
        // A destination heading with no times under it says nothing.
        .filter((journey) => journey.scheduledTimes.length > 0);

      // A line that never had a journey keeps its "sense busos" badge; one whose
      // every time has passed drops out, so the drawer can say so in one place.
      if (journeys.length === 0 && line.journeys.length > 0) return [];
      return [{ ...line, journeys }];
    });
  }, [details, now, awaitingLive]);

  /**
   * The soonest bus per *line*, for the strip at the top of the drawer.
   *
   * Per line, deliberately, not per journey: a line's directions are a detail
   * you want once you have picked a line, and two entries for "1" in a row you
   * read at a glance is a question nobody asked. The list below still splits
   * them.
   *
   * Built from `filteredSchedules`, so a time that has already passed can
   * never become the headline.
   */
  const nextByLine = useMemo(
    () =>
      new Map(
        soonestByLine(filteredSchedules, now).map((next) => [
          next.lineCode,
          next.arrivalTime,
        ]),
      ),
    [filteredSchedules, now],
  );

  // Distinguishes "this stop has no schedules" from "the schedules we have are
  // all in the past" — the second is stale data, and says to refresh.
  const hadTimes = useMemo(
    () =>
      (details?.schedules ?? []).some((line) =>
        line.journeys.some((journey) => journey.scheduledTimes.length > 0),
      ),
    [details],
  );

  // Only worth explaining the two badges when a timetable-only time is on screen.
  const hasTimetableOnlyTime = useMemo(
    () =>
      filteredSchedules.some((line) =>
        line.journeys.some((journey) =>
          journey.scheduledTimes.some((t) => !t.isRealTime),
        ),
      ),
    [filteredSchedules],
  );

  const { selectedLines, otherLines } = useMemo(() => {
    if (!filteredSchedules.length) {
      return { selectedLines: [], otherLines: [] };
    }

    const selectedRoutesSet = new Set(selectedRoutes);
    const selected: typeof filteredSchedules = [];
    const other: typeof filteredSchedules = [];

    for (const line of filteredSchedules) {
      if (selectedRoutesSet.has(line.lineCode)) {
        selected.push(line);
      } else {
        other.push(line);
      }
    }

    return { selectedLines: selected, otherLines: other };
  }, [filteredSchedules, selectedRoutes]);

  const showSections = selectedRoutes.length > 0;

  // Live buses relevant to this stop: the selected lines that actually serve it.
  const relevantLines = useMemo(() => {
    const selected = new Set(selectedRoutes);
    return (details?.routes ?? [])
      .map((r) => r.code)
      .filter((code) => selected.has(code));
  }, [details, selectedRoutes]);

  const { liveCount, liveApproximateCount } = useMemo(() => {
    const relevant = busPositions.filter((p) =>
      relevantLines.includes(p.lineCode),
    );
    return {
      liveCount: relevant.length,
      liveApproximateCount: relevant.filter((p) => p.confidence !== "high")
        .length,
    };
  }, [busPositions, relevantLines]);

  // Order matters. A real failure outranks the cap: with one of this stop's
  // lines predicted and failing while the others were skipped, the failure is
  // the actionable thing to say. "skipped" is only reached when nothing was
  // actually attempted for this stop, which is exactly what it means.
  const liveStatus = useMemo<LiveBusStatusValue>(() => {
    if (relevantLines.length === 0) return "idle";
    if (relevantLines.some((c) => lineBusStatus[c] === "loading"))
      return "loading";
    if (relevantLines.some((c) => lineBusStatus[c] === "done")) return "done";
    if (relevantLines.some((c) => lineBusStatus[c] === "error")) return "error";
    if (relevantLines.some((c) => lineBusStatus[c] === "skipped"))
      return "skipped";
    return "error";
  }, [relevantLines, lineBusStatus]);

  const nothingToShowYet = awaitingLive
    ? graceOverFor !== externalId || filteredSchedules.length === 0
    : !details && (isLoading || timetable.isLoading);
  // The legend explains the waiting state's badges, and stays for the live
  // times too: removing it as they arrive would move the list under a finger.
  const [legendFor, setLegendFor] = useState<string>();
  const isWaitingShown = awaitingLive && !nothingToShowYet;
  useEffect(() => {
    if (isWaitingShown) setLegendFor(externalId);
  }, [isWaitingShown, externalId]);

  if (nothingToShowYet) {
    return (
      <>
        <SrLabels variant={variant} />
        <StopDetailsSkeleton variant={variant} />
      </>
    );
  }

  // Only when there is nothing to show, neither live times nor the timetable.
  // React Query keeps `data` when a background refetch fails, and on a bad
  // signal at the stop itself readable times beat an error screen.
  if (!details) {
    return (
      <>
        <SrLabels variant={variant} />
        <StopDetailsError
          externalId={externalId}
          refetch={refetch}
          variant={variant}
        />
      </>
    );
  }

  const ago = formatTimeAgo(boardAt, lang);
  // The timetable was not "updated just now" in any sense a reader means.
  const updatedAt = isTimetable ? null : boardAt;
  const liveBuses: LiveBusSummary | null =
    isBusLocationEnabled && !details.deletedAt && (!isTimetable || awaitingLive)
      ? {
          status: liveStatus,
          count: liveCount,
          approximateCount: liveApproximateCount,
        }
      : null;

  const header = (
    <StopDetailsHeader
      externalId={externalId}
      name={details.name}
      position={{ lat: details.latitude, lng: details.longitude }}
      lines={details.routes}
      nextByLine={nextByLine}
      freshness={{
        dataUpdatedAt: updatedAt,
        awaitingLive,
        isFetching,
        refetch: () => void refetch(),
      }}
      variant={variant}
    />
  );

  const timesNotices = (
    <>
      {awaitingLive ? null : isTimetable ? (
        <RetryNotice isFetching={isFetching} refetch={refetch}>
          {t.timetableOnly}
        </RetryNotice>
      ) : (
        <>
          {isError && (
            <RetryNotice isFetching={isFetching} refetch={refetch}>
              {t.stale(ago, ago === mapCopy[lang].time.agoNow)}
            </RetryNotice>
          )}
          {details.timetableRoutes.length > 0 && (
            <RetryNotice isFetching={isFetching} refetch={refetch}>
              {t.timetableLines(
                details.timetableRoutes,
                t.joinLines(details.timetableRoutes),
              )}
            </RetryNotice>
          )}
        </>
      )}

      {/* A missing line looks exactly like a line with no buses left today, so
          it has to be named, or the person waits for a bus the drawer never
          mentions. */}
      {!awaitingLive && details.failedRoutes.length > 0 && (
        <RetryNotice isFetching={isFetching} refetch={refetch}>
          {t.partial(details.failedRoutes, t.joinLines(details.failedRoutes))}
        </RetryNotice>
      )}
    </>
  );

  const stopNotices = (
    <>
      {details.deletedAt && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          <span>
            {t.deleted}
            {/* Answers the question a dead pin on your own map raises: why is
                this still here, and how do I get rid of it? */}
            {isPreferida(externalId) && t.deletedSaved}
          </span>
        </div>
      )}

      {/* Says in words what the sparkle on the map pin means. */}
      {isNewStop(details.createdAt) && (
        <div className="text-muted-foreground border-border bg-muted/40 mt-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm">
          <Sparkle size={16} className="mt-0.5 shrink-0 fill-current" />
          <span>{t.newStop}</span>
        </div>
      )}
    </>
  );

  const group = (lines: Schedules) => (
    <ScheduleGroup
      lines={lines}
      colorMap={colorMap}
      now={now}
      getDrift={getDrift}
      awaitingLive={awaitingLive}
      variant={variant}
    />
  );

  const times =
    filteredSchedules.length === 0 ? (
      <div className="text-muted-foreground py-8 text-center">
        {hadTimes ? (
          <>
            <p>{t.allPassed}</p>
            <Button
              onClick={() => refetch()}
              variant="outline"
              size="sm"
              disabled={isFetching}
              className="mt-3"
            >
              {t.refresh}
            </Button>
          </>
        ) : (
          <p>{t.noSchedules}</p>
        )}
      </div>
    ) : !showSections ? (
      group(filteredSchedules)
    ) : isSheet ? (
      // The selected lines come first and need no heading to say so: their
      // badges are lit in the strip above the sheet.
      <>
        {group(selectedLines)}
        {otherLines.length > 0 && (
          <>
            <h3 className="text-muted-foreground pt-3 pb-1 text-[13px] font-semibold">
              {t.transfers}
            </h3>
            {group(otherLines)}
          </>
        )}
      </>
    ) : (
      <div>
        {selectedLines.length > 0 && (
          <div className="py-2">
            <div className="my-4 mb-2 flex items-center gap-2 px-1">
              <CheckCheck className="h-5 w-5" />
              <h3 className="text-lg font-bold">{t.selectedLines}</h3>
            </div>
            {group(selectedLines)}
          </div>
        )}
        {otherLines.length > 0 && (
          <div className="py-2">
            {selectedLines.length > 0 && <hr className="border-border my-2" />}
            <div className="my-4 mb-2 flex items-center gap-2 px-1">
              <ArrowRightLeft className="h-5 w-5" />
              <h3 className="text-lg font-bold">{t.transfers}</h3>
            </div>
            {group(otherLines)}
          </div>
        )}
      </div>
    );

  const timetableBody = (
    <>
      {/* Inside the scroller, not pinned above it: this is a key you read once,
          and on a phone every fixed row above the timetable is a row the
          timetable does not get. */}
      {(hasTimetableOnlyTime || legendFor === externalId) &&
        (!isTimetable || awaitingLive) && <ScheduleLegend />}
      {times}
      {/* The whole day's timetable, which this drawer never shows: it lists only
          the next few buses. A soft-deleted stop has no page. */}
      {!details.deletedAt && (
        <Link
          href={stopPath({ externalId, name: details.name })}
          className="hover:bg-muted/50 border-border mt-4 mb-2 flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors"
        >
          <CalendarDays size={16} aria-hidden className="shrink-0" />
          <span className="flex-1">{t.fullTimetable}</span>
          <ChevronRight
            size={16}
            aria-hidden
            className="text-muted-foreground shrink-0"
          />
        </Link>
      )}
    </>
  );

  if (isSheet) {
    return (
      <StopDetailsShell variant={variant} className="p-0">
        <SrLabels name={details.name} variant={variant} />
        {header}
        <ScrollArea
          // Radix lays the viewport's content out as a table, which grows to fit
          // a long stop name instead of truncating it.
          className="min-h-0 flex-1 [&>[data-slot=scroll-area-viewport]>div]:block!"
          viewportRef={viewportRef}
          // vaul must not also try to drag the sheet from in here. Its own
          // "scrolled to the top, so drag instead" detection cannot see this
          // gesture through (see `drawer-pull.ts`), and leaving it armed means
          // two things fighting over one finger.
          data-vaul-no-drag=""
          {...pull}
        >
          {/* The sheet is a full screen tall at every height and slides down to
              rest, so its end is below the window by `--snap-point-height`,
              which vaul sets. Padding by that much is what lets the last row
              scroll into view. It eases over vaul's own duration and curve, or
              the list jumps while the sheet is still moving. */}
          <div className="px-4 pt-1 pb-[calc(var(--snap-point-height,0px)+1rem)] transition-[padding] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]">
            {timesNotices}
            <LiveBusStatusLine summary={liveBuses}>
              <LastUpdated timestamp={updatedAt} awaitingLive={awaitingLive} />
              <RefreshButton
                isFetching={isFetching}
                refetch={refetch}
                // As wide as the close button, so the two icons line up.
                className="-mr-2 ml-auto h-8 w-9 [&_svg]:size-4"
              />
            </LiveBusStatusLine>
            {stopNotices}
            <StopNavigation externalId={externalId} />
            {timetableBody}
          </div>
        </ScrollArea>
      </StopDetailsShell>
    );
  }

  return (
    <StopDetailsShell variant={variant}>
      <SrLabels name={details.name} variant={variant} />
      {header}
      {timesNotices}
      <StopNavigation externalId={externalId} />
      {liveBuses && <LiveBusStatus {...liveBuses} />}
      {stopNotices}
      <ScrollArea
        className="mt-3 min-h-0 flex-1 pr-3"
        viewportRef={viewportRef}
      >
        <div>{timetableBody}</div>
        <ScrollBar orientation="vertical" />
      </ScrollArea>
    </StopDetailsShell>
  );
});

export default StopDetails;
