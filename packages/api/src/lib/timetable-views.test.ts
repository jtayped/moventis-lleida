import { describe, expect, it } from "vitest";
import { paradasFixtures } from "@moventis/shared/fixtures";
import {
  dayTypeOf,
  departuresAt,
  lineSegments,
  lineSummary,
  originDepartures,
  pickServiceDays,
  stopDepartures,
  typicalHeadway,
  journeyName,
  upcomingSchedules,
  type TimetableRowInput,
} from "./timetable-views";

const { line2Loop, line5Weekday, line6Segment1, line6Segment2, n1Saturday } =
  paradasFixtures;

describe("dayTypeOf", () => {
  it("reads the calendar date, not the host's zone", () => {
    expect(dayTypeOf("2026-10-03")).toBe("saturday");
    expect(dayTypeOf("2026-10-04")).toBe("sunday");
    expect(dayTypeOf("2026-10-05")).toBe("weekday");
    expect(dayTypeOf("2026-10-09")).toBe("weekday");
  });
});

describe("pickServiceDays", () => {
  it("passes over a weekday that runs fewer lines, like a holiday", () => {
    const days = pickServiceDays([
      { date: "2026-10-12", rows: 30 }, // a holiday monday
      { date: "2026-10-13", rows: 44 },
      { date: "2026-10-14", rows: 44 },
      { date: "2026-10-10", rows: 32 },
      { date: "2026-10-11", rows: 20 },
    ]);
    expect(days).toEqual({
      weekday: "2026-10-13",
      saturday: "2026-10-10",
      sunday: "2026-10-11",
    });
  });

  it("leaves out a day type the window does not hold", () => {
    expect(pickServiceDays([{ date: "2026-10-05", rows: 40 }])).toEqual({
      weekday: "2026-10-05",
    });
    expect(pickServiceDays([])).toEqual({});
  });
});

describe("departuresAt", () => {
  it("leaves a loop's terminal once, not again as it arrives", () => {
    const { parsed } = line2Loop;
    const terminal = parsed.stops[0]!;
    expect(parsed.stops[parsed.stops.length - 1]).toBe(terminal);

    const departures = departuresAt(parsed, terminal);
    expect(departures).toEqual(originDepartures(parsed));
    expect(departures).toHaveLength(51);
    // 06:53, the first bus out; 07:09 is only ever an arrival at the end.
    expect(departures[0]).toBe(413);
    expect(departures).not.toContain(429);
  });

  it("lists nothing where a segment ends, and the next segment's first stop instead", () => {
    const junction = line6Segment1.parsed.stops.at(-1)!;
    expect(line6Segment2.parsed.stops[0]).toBe(junction);

    expect(departuresAt(line6Segment1.parsed, junction)).toEqual([]);
    expect(departuresAt(line6Segment2.parsed, junction)).toHaveLength(40);
  });

  it("reads a stop's unpaired times, which no trip carries", () => {
    const { parsed } = line6Segment2;
    const entry = parsed.unpaired!.find((u) => u.position === 9)!;
    const stop = parsed.stops[9]!;
    expect(parsed.trips.every((trip) => trip.times[9] === null)).toBe(true);

    expect(departuresAt(parsed, stop)).toEqual(entry.times);
  });

  it("keeps times past midnight in order after the evening ones", () => {
    const departures = originDepartures(n1Saturday.parsed);
    expect(departures[0]).toBe(23 * 60);
    expect(departures.at(-1)).toBe(1710); // 04:30 the next morning
    expect(departures).toEqual([...departures].sort((a, b) => a - b));
  });

  it("is ascending with each minute once", () => {
    const departures = originDepartures(line5Weekday.parsed);
    expect(departures).toHaveLength(42);
    expect(new Set(departures).size).toBe(departures.length);
    expect(departures).toEqual([...departures].sort((a, b) => a - b));
  });
});

describe("typicalHeadway", () => {
  it("is the median gap", () => {
    // gaps 10, 15, 15, 80, 10: the 80-minute midday hole does not count
    expect(typicalHeadway([0, 10, 25, 40, 120, 130])).toBe(15);
    expect(typicalHeadway([0, 12, 24, 36])).toBe(12);
  });

  it("is null with too few departures to call it a frequency", () => {
    expect(typicalHeadway([400, 900])).toBeNull();
    expect(typicalHeadway([])).toBeNull();
  });
});

describe("lineSegments", () => {
  const variant = {
    description: "pla d'urgell - agrònoms",
    direction: "I",
    isPrincipal: true,
    trayectoIds: [2, 3],
  };
  const rows: TimetableRowInput[] = [
    { trayectoId: 2, date: "2026-10-05", timetable: line6Segment1.parsed },
    { trayectoId: 3, date: "2026-10-05", timetable: line6Segment2.parsed },
    { trayectoId: 3, date: "2026-10-03", timetable: line6Segment2.parsed },
  ];

  it("splits a concatenated variant into its segments, in order", () => {
    const segments = lineSegments([variant], rows, {
      weekday: "2026-10-05",
      saturday: "2026-10-03",
    });

    expect(segments.map((s) => s.trayectoId)).toEqual([2, 3]);
    expect(segments[0]!.stops).toEqual(line6Segment1.parsed.stops);
    expect(segments[0]!.departures.weekday).toHaveLength(46);
    expect(segments[0]!.departures.saturday).toBeUndefined();
    expect(segments[1]!.departures.saturday).toHaveLength(40);
    expect(segments[1]!.description).toBe(variant.description);
  });

  it("reads only the chosen dates, and drops a segment none of them runs", () => {
    const segments = lineSegments([variant], rows, { saturday: "2026-10-03" });
    expect(segments.map((s) => s.trayectoId)).toEqual([3]);
  });

  it("lists a trayecto once even when two variants share it", () => {
    const segments = lineSegments([variant, variant], rows, {
      weekday: "2026-10-05",
    });
    expect(segments).toHaveLength(2);
  });
});

describe("lineSummary", () => {
  it("spans every segment's first stop, and takes the frequency from the busiest", () => {
    const segments = lineSegments(
      [
        {
          description: "",
          direction: "I",
          isPrincipal: true,
          trayectoIds: [2, 3],
        },
      ],
      [
        { trayectoId: 2, date: "2026-10-05", timetable: line6Segment1.parsed },
        { trayectoId: 3, date: "2026-10-05", timetable: line6Segment2.parsed },
      ],
      { weekday: "2026-10-05" },
    );
    const one = originDepartures(line6Segment1.parsed);
    const two = originDepartures(line6Segment2.parsed);

    expect(lineSummary(segments)).toEqual({
      weekday: {
        first: Math.min(one[0]!, two[0]!),
        last: Math.max(one.at(-1)!, two.at(-1)!),
        headway: typicalHeadway(one),
      },
    });
  });
});

describe("stopDepartures", () => {
  const days = { weekday: "2026-10-05", saturday: "2026-10-03" };

  it("groups by line and where the bus is heading", () => {
    const junction = line6Segment1.parsed.stops.at(-1)!;
    const groups = stopDepartures(
      junction,
      [
        {
          lineCode: "6",
          trayectoId: 2,
          date: "2026-10-05",
          timetable: line6Segment1.parsed,
        },
        {
          lineCode: "6",
          trayectoId: 3,
          date: "2026-10-05",
          timetable: line6Segment2.parsed,
        },
      ],
      days,
    );

    // Segment 1 only arrives here; segment 2 leaves towards its own end.
    expect(groups).toEqual([
      {
        lineCode: "6",
        destination: line6Segment2.parsed.stops.at(-1),
        departures: { weekday: departuresAt(line6Segment2.parsed, junction) },
      },
    ]);
  });

  it("merges segments that share a line and a destination", () => {
    const { parsed } = line2Loop;
    const terminal = parsed.stops[0]!;
    const later = {
      ...parsed,
      trips: parsed.trips.map((trip) => ({
        ...trip,
        times: trip.times.map((t) => (t === null ? t : t + 1)),
      })),
    };
    const groups = stopDepartures(
      terminal,
      [
        { lineCode: "2", trayectoId: 4, date: "2026-10-05", timetable: parsed },
        { lineCode: "2", trayectoId: 5, date: "2026-10-05", timetable: later },
      ],
      days,
    );

    expect(groups).toHaveLength(1);
    expect(groups[0]!.destination).toBe(terminal);
    expect(groups[0]!.departures.weekday).toHaveLength(51 * 2);
  });

  it("files each row under its date's day type and skips other dates", () => {
    const stop = line5Weekday.parsed.stops[3]!;
    const row = (date: string) => ({
      lineCode: "5",
      trayectoId: 13,
      date,
      timetable: line5Weekday.parsed,
    });
    const groups = stopDepartures(
      stop,
      [row("2026-10-03"), row("2026-10-07")],
      days,
    );

    expect(Object.keys(groups[0]!.departures)).toEqual(["saturday"]);
  });

  it("sorts line codes numerically", () => {
    const stop = line5Weekday.parsed.stops[3]!;
    const groups = stopDepartures(
      stop,
      ["10", "9", "n1"].map((lineCode) => ({
        lineCode,
        trayectoId: 13,
        date: "2026-10-05",
        timetable: line5Weekday.parsed,
      })),
      days,
    );
    expect(groups.map((g) => g.lineCode)).toEqual(["9", "10", "n1"]);
  });
});

describe("journeyName", () => {
  it.each([
    ["a - b", [2, 3], 2, "a - b"],
    ["a - b", [2, 3], 3, "b - a"],
    ["a - b", [9], 9, "a - b"],
    ["a - b - c", [2, 3], 3, "a - b - c"],
    ["loop", [2, 3], 3, "loop"],
  ])("names %s %j segment %i as %s", (description, ids, id, expected) => {
    expect(journeyName(description, ids, id)).toBe(expected);
  });
});

describe("upcomingSchedules", () => {
  const line2 = {
    line: { externalId: "130", code: "2", name: "ronda" },
    journey: "ronda",
    trayectoId: 4,
    date: "2026-10-05",
    timetable: line2Loop.parsed,
  };
  const n1 = {
    line: { externalId: "717", code: "n1", name: "nit" },
    journey: "nit",
    trayectoId: 1,
    date: "2026-10-10",
    timetable: n1Saturday.parsed,
  };
  const terminal = line2Loop.parsed.stops[0]!;
  const n1Origin = n1Saturday.parsed.stops[0]!;

  it("lists the next departures as timetable times, in Lleida's clock", () => {
    // 06:53 is the first bus out; Lleida is on UTC+2 in october.
    const [line] = upcomingSchedules(
      terminal,
      [line2],
      new Date("2026-10-05T04:00:00Z"),
    );
    expect(line).toMatchObject({ externalLineId: "130", lineCode: "2" });
    const times = line!.journeys[0]!.scheduledTimes;
    expect(times).toHaveLength(5);
    expect(times[0]).toEqual({
      arrivalTime: new Date("2026-10-05T04:53:00Z"),
      isRealTime: false,
      accessible: null,
    });
  });

  it("merges two segments of one journey, each minute once", () => {
    const now = new Date("2026-10-05T04:00:00Z");
    expect(
      upcomingSchedules(terminal, [line2, { ...line2, trayectoId: 5 }], now),
    ).toEqual(upcomingSchedules(terminal, [line2], now));
  });

  it("keeps yesterday's night service after midnight", () => {
    // 01:00 on sunday, inside saturday's 22:50 to 05:15 service.
    const now = new Date("2026-10-10T23:00:00Z");
    const [line] = upcomingSchedules(n1Origin, [n1], now);
    const next = line!.journeys[0]!.scheduledTimes[0]!.arrivalTime.getTime();
    expect(next).toBeGreaterThan(now.getTime());
    expect(next - now.getTime()).toBeLessThan(2 * 60 * 60 * 1000);
  });

  it("lists the arrivals where a segment only finishes", () => {
    const oneWay = {
      stops: ["a", "b"],
      trips: [{ id: 1, times: [600, 615] }],
    };
    const [line] = upcomingSchedules(
      "b",
      [{ ...line2, timetable: oneWay }],
      new Date("2026-10-05T04:00:00Z"),
    );
    // 10:15 in Lleida.
    expect(line!.journeys[0]!.scheduledTimes[0]!.arrivalTime).toEqual(
      new Date("2026-10-05T08:15:00Z"),
    );
  });

  it("orders lines by number, as a live board does", () => {
    const as = (code: string) => ({
      ...line2,
      line: { externalId: code, code, name: code },
    });
    const now = new Date("2026-10-05T04:00:00Z");
    expect(
      upcomingSchedules(terminal, ["10", "2", "n1", "1"].map(as), now).map(
        (l) => l.lineCode,
      ),
    ).toEqual(["1", "2", "10", "n1"]);
  });

  it("keeps a line with nothing left to run, without journeys", () => {
    const [line] = upcomingSchedules(
      terminal,
      [line2],
      new Date("2026-10-06T12:00:00Z"),
    );
    expect(line).toMatchObject({ lineCode: "2", journeys: [] });
  });
});
