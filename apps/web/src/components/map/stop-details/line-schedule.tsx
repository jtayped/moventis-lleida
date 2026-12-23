import { memo } from "react";
import { Badge } from "@/components/ui/badge";
import ArrivalTimeCard, { LiveCardSkeleton } from "./arrival-time-item";
import type { Schedules } from "@moventis/shared";
import type { DriftLookup } from "@/hooks/use-arrival-drift";
import { getContrastTextColor } from "@/lib/contrast";
import { TriangleAlert } from "lucide-react";
import { useLang } from "@/i18n/lang-context";
import { stopDetailsCopy } from "@/i18n/copy/stop-details";
import type { StopDetailsVariant } from "@/components/map/stop-details/shell";

type Journey = Schedules[number]["journeys"][number];

interface StopScheduleLineProps {
  line: Schedules[number];
  color: string;
  now: number;
  getDrift: DriftLookup;
  /** The live times are still loading, and these are the timetable's. */
  awaitingLive: boolean;
  variant: StopDetailsVariant;
}

/** One direction of one line: its next bus as the headline, then the rest. */
const JourneyTimes = ({
  journey,
  now,
  getDrift,
  awaitingLive,
}: {
  journey: Journey;
  now: number;
  getDrift: DriftLookup;
  awaitingLive: boolean;
}) => {
  // The headline card is per direction, not per stop. One big card for the whole
  // drawer made the choice of line look arbitrary — what you came to read is the
  // next bus on *your* line.
  //
  // Held by reference, not by timestamp: `getDrift` is a Map keyed by object
  // identity, and two buses of one journey can share a minute. Past times are
  // already gone — these lines come from `filteredSchedules` in `index.tsx`.
  //
  // None while the live times load: a printed time in that place would read as
  // the next bus, and then change.
  const leadTime = awaitingLive
    ? undefined
    : journey.scheduledTimes.reduce<
        Journey["scheduledTimes"][number] | undefined
      >(
        (soonest, t) =>
          !soonest || t.arrivalTime.getTime() < soonest.arrivalTime.getTime()
            ? t
            : soonest,
        undefined,
      );
  const otherTimes = journey.scheduledTimes.filter((t) => t !== leadTime);

  return (
    <>
      {awaitingLive && <LiveCardSkeleton />}
      {leadTime && (
        <ArrivalTimeCard
          journey={leadTime}
          isNext
          now={now}
          drift={getDrift(leadTime)}
        />
      )}
      {otherTimes.length > 0 && (
        <div
          className={
            leadTime || awaitingLive ? "mt-2 grid gap-2" : "grid gap-2"
          }
          style={{
            gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))",
          }}
        >
          {/* Two buses of the same journey can be due in the same minute, and a
              timestamp key collides when they are. */}
          {otherTimes.map((time, idx) => (
            <ArrivalTimeCard
              key={idx}
              journey={time}
              isNext={false}
              now={now}
              drift={getDrift(time)}
            />
          ))}
        </div>
      )}
    </>
  );
};

/**
 * Memoized because a busy stop has some thirty arrival cards under these, and
 * the drawer renders for things none of them show: a refresh starting, a star.
 */
export const StopScheduleLine = memo(function StopScheduleLine({
  line,
  color,
  now,
  getDrift,
  awaitingLive,
  variant,
}: StopScheduleLineProps) {
  const t = stopDetailsCopy[useLang()].lineSchedule;

  const incident = line.incidencias != null && (
    <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
      <TriangleAlert size={14} className="mt-0.5 shrink-0" />
      <span>{t.incident}</span>
    </div>
  );
  const noBuses = (
    <Badge variant="outline" className="font-normal">
      {t.noBuses}
    </Badge>
  );

  // One heading per direction instead of a line heading over a direction
  // heading: the badge already says which line it is, and the destination is
  // what tells two of its rows apart.
  if (variant === "sheet") {
    const heading = (name: string) => (
      <h4 className="mb-2 flex items-center gap-2">
        <span
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-[15px] font-semibold"
          style={{ backgroundColor: color, color: getContrastTextColor(color) }}
        >
          {line.lineCode}
        </span>
        <span className="line-clamp-2 text-[15px] leading-5 font-semibold">
          {name}
        </span>
      </h4>
    );

    if (line.journeys.length === 0) {
      return (
        <div className="py-2">
          {heading(line.lineName)}
          {incident}
          {noBuses}
        </div>
      );
    }
    return line.journeys.map((journey, idx) => (
      <div key={journey.name} className="py-2">
        {heading(journey.name)}
        {idx === 0 && incident}
        <JourneyTimes
          journey={journey}
          now={now}
          getDrift={getDrift}
          awaitingLive={awaitingLive}
        />
      </div>
    ));
  }

  return (
    <div className="py-3">
      <div className="flex items-center gap-3 pr-2 pb-2">
        <span
          className="flex size-8 items-center justify-center rounded-lg text-lg"
          style={{
            backgroundColor: color,
            color: getContrastTextColor(color),
          }}
        >
          {line.lineCode}
        </span>
        <span className="text-muted-foreground truncate text-lg">
          {line.lineName}
        </span>
      </div>

      {incident}

      <div className="flex flex-col gap-3">
        {line.journeys.length > 0
          ? line.journeys.map((journey) => (
              <div key={journey.name}>
                <h4 className="text-muted-foreground mb-2 text-sm font-medium capitalize">
                  {journey.name}
                </h4>
                <JourneyTimes
                  journey={journey}
                  now={now}
                  getDrift={getDrift}
                  awaitingLive={awaitingLive}
                />
              </div>
            ))
          : noBuses}
      </div>
    </div>
  );
});

export default StopScheduleLine;
