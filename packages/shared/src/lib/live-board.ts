import type { Schedules } from "../types/schedule";

/**
 * Marks a request nobody is waiting on, so the server queues its Moventis call
 * behind the ones somebody is.
 */
export const LOW_PRIORITY_HEADER = "x-low-priority";

export interface NextArrival {
  lineCode: string;
  arrivalTime: Date;
}

/** The next bus still due of each line, soonest line first. */
export function soonestByLine(
  schedules: Schedules,
  now: number,
): NextArrival[] {
  const soonest = new Map<string, Date>();
  for (const { lineCode, journeys } of schedules) {
    for (const journey of journeys) {
      for (const { arrivalTime } of journey.scheduledTimes) {
        if (arrivalTime.getTime() <= now) continue;
        const best = soonest.get(lineCode);
        if (!best || arrivalTime < best) soonest.set(lineCode, arrivalTime);
      }
    }
  }
  return [...soonest]
    .map(([lineCode, arrivalTime]) => ({ lineCode, arrivalTime }))
    .sort((a, b) => a.arrivalTime.getTime() - b.arrivalTime.getTime());
}
