import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { createTRPCClient } from "@trpc/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type AppRouter } from "@moventis/api";
import { LOW_PRIORITY_HEADER } from "@moventis/shared";
import { priorityLink } from "../trpc/priority-link";
import {
  freshFor,
  isAwaitingAnother,
  STOP_FRESH_MS,
  takeOver,
  timetableWhileWaiting,
} from "./stop-live";

const queryKey = ["stops.get", "10219"];

/** Every HTTP request the client sends, none of which is ever answered. */
function recordRequests() {
  const sent: { url: string; low: boolean }[] = [];
  vi.stubGlobal("fetch", (url: string, init: { headers: HeadersInit }) => {
    const low = new Headers(init.headers).has(LOW_PRIORITY_HEADER);
    sent.push({ url: String(url), low });
    return new Promise(() => undefined);
  });
  return sent;
}

function setup() {
  const sent = recordRequests();
  const trpc = createTRPCClient<AppRouter>({
    links: [priorityLink("http://test.local/api/trpc")],
  });
  const client = new QueryClient();
  const observe = (externalId: string, lowPriority: boolean) =>
    new QueryObserver(client, {
      queryKey: ["stops.get", externalId],
      queryFn: () =>
        trpc.stops.get.query({ externalId }, { context: { lowPriority } }),
    });
  return { sent, client, observe };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("opening a stop while its pin's request is pending", () => {
  it("sends the request again at high priority", async () => {
    const { sent, client, observe } = setup();
    observe("10219", true).subscribe(() => undefined);
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(isAwaitingAnother(client, queryKey)).toBe(true);
    const drawer = observe("10219", false);
    drawer.subscribe(() => undefined);
    // Subscribing alone joins the pin's request: nothing new is sent.
    expect(sent).toHaveLength(1);
    void takeOver(client, queryKey, () => drawer.refetch());

    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.map((r) => r.low)).toEqual([true, false]);
  });

  it("does not send a tapped stop's request in the pins' batch", async () => {
    const { sent, observe } = setup();

    observe("1", true).subscribe(() => undefined);
    observe("2", true).subscribe(() => undefined);
    observe("3", false).subscribe(() => undefined);

    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.find((r) => !r.low)?.url).not.toContain("stops.get,");
    expect(sent.find((r) => r.low)?.url).toContain("stops.get,stops.get");
  });
});

describe("how long a held board stays fresh", () => {
  const held = (ageMs: number, receivedAgoMs = 0) => {
    const client = new QueryClient();
    client.setQueryData(
      queryKey,
      { ageMs },
      { updatedAt: Date.now() - receivedAgoMs },
    );
    return client;
  };

  it("counts from when the server read it", () => {
    const stale = freshFor(STOP_FRESH_MS);
    expect(stale({ state: { data: { ageMs: 0 } } })).toBe(STOP_FRESH_MS);
    expect(stale({ state: { data: { ageMs: 18_000 } } })).toBe(12_000);
    expect(stale({ state: { data: { ageMs: 90_000 } } })).toBe(0);
    expect(stale({ state: {} })).toBe(0);
  });

  it.each([
    ["fresh", 5_000, 5_000, false],
    ["old when it arrived", 40_000, 0, true],
    ["held too long", 0, 40_000, true],
  ])(
    "takes over a pending refresh of a board that is %s: %#",
    (_, ageMs, receivedAgoMs, expected) => {
      const client = held(ageMs, receivedAgoMs);
      void client.fetchQuery({
        queryKey,
        queryFn: () => new Promise<{ ageMs: number }>(() => undefined),
        staleTime: 0,
      });

      expect(isAwaitingAnother(client, queryKey)).toBe(expected);
    },
  );

  it("leaves alone a stop nothing is being asked about", () => {
    expect(isAwaitingAnother(held(90_000), queryKey)).toBe(false);
  });
});

describe("the timetable shown while live times load", () => {
  const now = Date.parse("2026-10-05T10:00:00Z");
  const line = (lineCode: string, ...journeys: number[][]) => ({
    externalLineId: lineCode,
    lineCode,
    lineName: `line ${lineCode}`,
    incidencias: null,
    selected: false,
    journeys: journeys.map((minutes, i) => ({
      name: `journey ${i}`,
      scheduledTimes: minutes.map((m) => ({
        arrivalTime: new Date(now + m * 60_000),
        isRealTime: false,
        accessible: null,
      })),
    })),
  });
  const shown = (...lines: ReturnType<typeof line>[]) =>
    timetableWhileWaiting(lines, now).map((l) => [
      l.lineCode,
      ...l.journeys.map((j) =>
        j.scheduledTimes.map((t) => (t.arrivalTime.getTime() - now) / 60_000),
      ),
    ]);

  it("leaves the first place to the live bus and drops passed times", () => {
    expect(shown(line("1", [-2, 5, 20, 35, 50, 65]))).toEqual([
      ["1", [5, 20, 35, 50]],
    ]);
  });

  it("leaves out journeys a live board would not list yet", () => {
    expect(shown(line("6", [10, 400], [600]))).toEqual([["6", [10, 400]]]);
  });

  it("says nothing about a line with no buses in reach", () => {
    expect(shown(line("9"), line("6", [600]), line("4", [-1]))).toEqual([]);
  });
});
