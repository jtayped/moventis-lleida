"use client";
import StopDetails from "@/components/map/stop-details";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { api } from "@/trpc/react";
import { useDebounce } from "@/hooks/use-debounce";
import { useDrawerDismissDrag } from "@/hooks/use-drawer-dismiss-drag";
import { useLineBuses, type LineBuses } from "@/hooks/use-line-buses";
import { usePreferides } from "@/hooks/use-preferides";
import { useSettings } from "@/hooks/use-settings";
import { useIsDesktop } from "@/hooks/use-is-desktop";
import { useUrlSelection } from "@/hooks/use-url-selection";
import { track, type StopOpenSource } from "@/lib/analytics";
import { keepPreviousData } from "@tanstack/react-query";
import type { Lines, Line } from "@moventis/shared";
import type { Stop } from "@moventis/db";
import type { StopWithLines } from "@moventis/api";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/**
 * How much of the sheet the peek snap shows: the pinned header at its tallest,
 * which is a two-line stop name over a strip of stacked badges and times. Keep
 * the two in step.
 *
 * A pixel number and not a `calc()`: vaul does `parseInt(snapPoint, 10)`, so a
 * `calc()` string becomes `NaN` and the sheet lands nowhere.
 */
export const PEEK_CONTENT_PX = 116;
const PEEK_SNAP = `${PEEK_CONTENT_PX}px`;
const MID_SNAP = 0.65;
const FULL_SNAP = 0.94;
const SNAP_POINTS: (string | number)[] = [PEEK_SNAP, MID_SNAP, FULL_SNAP];
const SNAP_NAMES = ["peek", "mid", "full"] as const;
const DEFAULT_SNAP: number = MID_SNAP;

const snapName = (snap: string | number | null) =>
  snap === null ? undefined : SNAP_NAMES[SNAP_POINTS.indexOf(snap)];

/** Stand-ins for data that has not arrived. A `= []` default is a new array on
 *  every render, which would re-run everything derived from it. */
const NO_ROUTES: Line[] = [];
const NO_LINES: Lines[] = [];
const NO_STOPS: StopWithLines[] = [];
const NO_SAVED_STOPS: Stop[] = [];

/**
 * What the map needs from the per-line stop queries. Outside the component so
 * its identity never changes: React Query then keeps handing back the same
 * object until a query does, where a bare `useQueries` returns a new array on
 * every render.
 */
const combineRouteStops = (
  queries: {
    data: StopWithLines[] | undefined;
    isLoading: boolean;
    isError: boolean;
    refetch: () => Promise<unknown>;
  }[],
) => ({
  lists: queries.map((q) => q.data),
  isLoading: queries.some((q) => q.isLoading),
  failed: queries.filter((q) => q.isError).map((q) => q.refetch),
});

interface BusFinderValue {
  routes: Line[];
  stops: StopWithLines[];
  selectedRoutes: Lines[];
  isLoadingStops: boolean;
  /**
   * Any of the stop queries behind the map failed. They all fall back to an
   * empty list, which on a map is indistinguishable from a line that genuinely
   * has no stops — so the failure has to be said out loud somewhere.
   */
  stopsError: boolean;
  /** Refetches only the stop queries that failed. */
  retryStops: () => void;
  toggleRoute: (routeId: Lines) => void;
  isRouteSelected: (routeId: Lines) => boolean;
  /** Routes that have at least one operating day today. */
  activeRouteCodes: Lines[];
  /**
   * Opens the stop drawer. Takes a `Stop.externalId` (the `?stop=` param).
   *
   * `source` is for the analytics event only — it never changes what opens, and
   * defaults to "pin" because the map is where most of these come from and
   * every other caller is a single known place.
   */
  selectStop: (externalId: string, source?: StopOpenSource) => void;
  /**
   * Arms the stop drawer's close, and closes it. The drawer spends its life
   * `dismissible={false}` so no stray drag can discard the stop, which means
   * every deliberate close has to come through here: the header's X, Escape,
   * and the swipe down from the peek.
   * See the comment in `BusFinderProvider`.
   */
  requestCloseStop: () => void;
  /**
   * Moves the stop drawer one snap point up (`1`) or down (`-1`). Clamped at
   * the top; below the peek there is no snap left, so a step down from there
   * closes the drawer instead. Drives the pull-past-the-edge gesture in
   * `StopDetails`.
   */
  stepDrawerSnap: (delta: number) => void;
  /** Drops the stop sheet to its smallest height, to show what is behind it. */
  peekDrawer: () => void;
  /**
   * The query `stops` actually reflects. The field needs it to tell "no matches"
   * apart from "the debounce hasn't fired yet" — on the raw query, the first
   * keystroke would report zero results before anything had been searched.
   */
  debouncedSearchQuery: string;
  /** `externalId` of the stop whose drawer is open, if any. */
  selectedStopId: string | null;
  /**
   * Whether live bus prediction is turned on — the device's own opt-in from the
   * settings panel (`useSettings`), off by default since it's still
   * experimental. Consumers must gate any live-bus UI on this directly rather
   * than inferring it from an empty `useLiveBuses().statusByLine`, which reads
   * as "error".
   */
  isBusLocationEnabled: boolean;

  /*
   * Saved stops (`preferides`). A device-local list held in localStorage that
   * behaves like a line in the UI — one toggleable badge in the same strip — but
   * is plumbed entirely separately from `selectedRoutes`, which feeds per-line
   * stop queries, the live bus prediction, the drawer's selected/correspondence
   * split and the `?lines=` param. A synthetic code in that array would poison
   * all five, and preferides have no line to poison them with.
   */
  /**
   * Saved stops as they should be drawn: empty while hidden, and with anything
   * already on the map through a selected line removed, so no stop gets two
   * markers stacked at identical coordinates.
   */
  preferidesStops: Stop[];
  /**
   * The colour of a stop's pin: the selected line's, if it is the only one and
   * serves the stop. Saved and linked stops can be off that line, and those keep
   * the default pin.
   */
  pinColorOf: (stop: Pick<Stop, "externalId">) => string | undefined;
  /** How many stops are saved, whether or not they're being shown. */
  preferidesCount: number;
  /** Whether saved stops are drawn on the map. */
  showPreferides: boolean;
  /**
   * Unlike `toggleRoute`, this leaves an open drawer alone — hiding the list
   * changes nothing about what that drawer is showing.
   */
  togglePreferides: () => void;
  /** True saved state, ungated by visibility — the drawer's star needs the truth. */
  isPreferida: (externalId: string) => boolean;
  togglePreferida: (externalId: string) => void;
  /**
   * The device declined the storage notice, so nothing can be saved. Distinct
   * from "nothing saved yet": the star has to say why it does nothing rather
   * than look broken. The line strip's badge needs no such treatment — it is
   * already hidden while `preferidesCount` is 0, which declining guarantees.
   */
  preferidesDisabled: boolean;
  /** Unsaves every stop at once — the settings panel's data-management action. */
  clearPreferides: () => void;
}

const BusFinderContext = createContext<BusFinderValue | undefined>(undefined);

/**
 * The search field's text as typed. Apart from the rest because it changes on
 * every keystroke, and only the field and one hint read it: in the main context
 * each letter would render the map, its pins and the open timetable.
 */
const SearchQueryContext = createContext<
  readonly [string, (query: string) => void]
>(["", () => undefined]);

export const useSearchQuery = () => useContext(SearchQueryContext);

/**
 * The located buses of every selected line and each line's fetch status. Apart
 * from the rest because every predicted line answers on its own, all of them
 * every 25 s: in the main context each answer would render the whole map shell.
 */
const LiveBusesContext = createContext<LineBuses>({
  positions: [],
  statusByLine: {},
});

export const useLiveBuses = () => useContext(LiveBusesContext);

export const BusFinderProvider = ({
  children,
  initialLines = [],
  initialStopId = null,
}: {
  children: React.ReactNode;
  /** Line codes from `?lines=`, already validated against existing routes. */
  initialLines?: Lines[];
  /** `Stop.externalId` from `?stop=`. */
  initialStopId?: string | null;
}) => {
  const [selectedRoutes, setSelectedRoutes] = useState<Lines[]>(initialLines);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(
    initialStopId,
  );
  const [searchQuery, setSearchQuery] = useState("");
  const search = useMemo(
    () => [searchQuery, setSearchQuery] as const,
    [searchQuery],
  );

  useUrlSelection(selectedRoutes, selectedStopId);

  const debouncedQuery = useDebounce(searchQuery);

  const { data: routes = NO_ROUTES } = api.routes.getAll.useQuery(undefined, {
    staleTime: 24 * 60 * 60 * 1000, // treat as fresh for 24h; seeded by SSR prefetch
  });

  const { data: activeRouteCodes = NO_LINES } =
    api.routes.getTodayActive.useQuery(undefined, {
      staleTime: 60 * 60 * 1000, // treat as fresh for 1 hour
    });

  // One query per selected route so React Query caches each line independently.
  const {
    lists: routeStopLists,
    isLoading: areRouteStopsLoading,
    failed: failedRouteStops,
  } = api.useQueries(
    (t) =>
      selectedRoutes.map((code) => t.stops.getByRoute({ routeCode: code })),
    { combine: combineRouteStops },
  );

  // Search-only query: only runs when there are no selected routes but the user
  // is typing a name search.
  const {
    data: searchStops,
    isLoading: isSearchLoading,
    isError: isSearchError,
    refetch: refetchSearch,
  } = api.stops.getMany.useQuery(
    { routeCodes: [], query: debouncedQuery },
    {
      enabled: selectedRoutes.length === 0 && debouncedQuery.trim().length > 0,
    },
  );

  // Stops of all selected routes, deduplicated (lines share stops).
  const routeStops = useMemo(() => {
    const map = new Map<string, StopWithLines>();
    for (const list of routeStopLists) {
      for (const stop of list ?? []) {
        map.set(stop.id, stop);
      }
    }
    return [...map.values()];
  }, [routeStopLists]);

  const pinColorOf = useMemo<BusFinderValue["pinColorOf"]>(() => {
    const color =
      selectedRoutes.length === 1
        ? routes.find((r) => r.code === selectedRoutes[0])?.color
        : undefined;
    const onLine = new Set(routeStops.map((s) => s.externalId));
    return (stop) => (onLine.has(stop.externalId) ? color : undefined);
  }, [selectedRoutes, routes, routeStops]);

  // Apply client-side name filter when routes are selected and a query is typed.
  const stops = useMemo(() => {
    if (selectedRoutes.length === 0) {
      return searchStops ?? NO_STOPS;
    }
    if (!debouncedQuery.trim()) {
      return routeStops;
    }
    const q = debouncedQuery.toLowerCase();
    return routeStops.filter((s) => s.name.toLowerCase().includes(q));
  }, [selectedRoutes.length, searchStops, routeStops, debouncedQuery]);

  const isLoadingStops =
    areRouteStopsLoading || (selectedRoutes.length === 0 && isSearchLoading);

  // Every one of these queries falls back to `[]`, so a failure draws an empty
  // map or an empty search instead of saying anything went wrong.
  const stopsError = failedRouteStops.length > 0 || isSearchError;

  const retryStops = useCallback(() => {
    for (const refetch of failedRouteStops) void refetch();
    if (isSearchError) void refetchSearch();
  }, [failedRouteStops, isSearchError, refetchSearch]);

  const {
    ids: preferidesIds,
    visible: showPreferides,
    disabled: preferidesDisabled,
    isPreferida,
    togglePreferida,
    toggleVisible: togglePreferides,
    clear: clearPreferides,
  } = usePreferides();

  // The settings panel's own opt-in for the live bus prediction — off by
  // default, since it's still experimental. Read here rather than inside
  // `useLineBuses` so the one flag drives both the fetch below and
  // `isBusLocationEnabled` in the context value, instead of two copies of the
  // same setting drifting apart.
  const {
    settings: { liveBusPrediction: isBusLocationEnabled },
  } = useSettings();

  // Resolves the saved ids to stops. Cached for an hour: a stop's coordinates and
  // name barely move, and this runs on every page load for every saved stop.
  //
  // Every save changes the id set, and so the query key. Holding the previous
  // result keeps the other saved pins on the map while the new set resolves,
  // instead of blanking the whole layer to add one stop to it.
  const { data: savedStops = NO_SAVED_STOPS } =
    api.stops.getByExternalIds.useQuery(
      { externalIds: preferidesIds },
      {
        enabled: preferidesIds.length > 0,
        staleTime: 60 * 60 * 1000,
        placeholderData: keepPreviousData,
      },
    );

  // Kept out of `isLoadingStops` on purpose. That flag drives the search field's
  // spinner, which is about the query the user just typed; a background resolve
  // of the saved list has nothing to do with it.
  //
  // Intersected with the live ids, and not merely deduplicated against the map:
  // `keepPreviousData` answers a disabled query with the *previous* id set's
  // stops and never replaces them, so emptying the list — unsaving the last one,
  // or declining the storage notice — would otherwise leave its pins on the map
  // until a reload. Declining has to clear them in the same tick it clears the
  // device.
  const preferidesStops = useMemo(() => {
    if (!showPreferides || preferidesIds.length === 0) return NO_SAVED_STOPS;
    const saved = new Set(preferidesIds);
    const onMap = new Set(stops.map((s) => s.externalId));
    return savedStops.filter(
      (s) => saved.has(s.externalId) && !onMap.has(s.externalId),
    );
  }, [showPreferides, preferidesIds, savedStops, stops]);

  const isRouteSelected = useCallback(
    (routeCode: Lines) => selectedRoutes.includes(routeCode),
    [selectedRoutes],
  );

  const toggleRoute = useCallback(
    (routeCode: Lines) => {
      track("line toggled", {
        code: routeCode,
        selected: !isRouteSelected(routeCode),
      });
      setSelectedRoutes((currentRoutes) =>
        currentRoutes.includes(routeCode)
          ? currentRoutes.filter((id) => id !== routeCode)
          : [...currentRoutes, routeCode],
      );
      setSelectedStopId(null);
    },
    [isRouteSelected],
  );

  // Stable so the memoized map pins don't re-render on every provider update.
  const selectStop = useCallback(
    (externalId: string, source: StopOpenSource = "pin") => {
      track("stop opened", { source });
      setSelectedStopId(externalId);
      // For the stop that is already open: its id does not change, so the
      // effect that raises the sheet for a new one never runs.
      setSnap(DEFAULT_SNAP);
    },
    [],
  );

  /**
   * vaul's two halves of "closeable" are the same flag, and we need them apart.
   *
   * `dismissible={false}` is the only thing that stops a drag past the bottom
   * snap from throwing the stop away — it makes vaul ignore a downward drag at
   * the first snap outright, which also sidesteps a vaul bug where the same
   * gesture with `dismissible` on indexes snap point −1 and strands the sheet
   * wherever the finger left it. So it is false while the sheet is in use and
   * true for the close itself.
   */
  const [closing, setClosing] = useState(false);
  const requestCloseStop = useCallback(() => setClosing(true), []);

  // The `?stop=` open, which `selectStop` never sees: the drawer is already open
  // on the first render, seeded from `initialStopId`. Fired from a mount effect
  // rather than at module scope so it counts once per visit, not once per render
  // — and only once, since `initialStopId` is a prop that can't change here.
  const reportedInitialStop = useRef(false);
  useEffect(() => {
    if (!initialStopId || reportedInitialStop.current) return;
    reportedInitialStop.current = true;
    track("stop opened", { source: "url" });
  }, [initialStopId]);

  // One event per search, not one per keystroke: fired on the edge from an empty
  // debounced query to a non-empty one, and reset when the field is cleared. The
  // query text is deliberately never sent — see `lib/analytics.ts`.
  const hadQuery = useRef(false);
  useEffect(() => {
    const hasQuery = debouncedQuery.trim().length > 0;
    if (hasQuery && !hadQuery.current) track("search used");
    hadQuery.current = hasQuery;
  }, [debouncedQuery]);

  // Wrapped rather than tracked inside `usePreferides`: the hook is the storage
  // layer and has no business knowing about analytics, and `saved` is the state
  // the toggle is moving *to*, which only the caller's side of it can name.
  // Both wrappers stay silent when saving is off, since nothing then happens.
  const trackedTogglePreferida = useCallback(
    (externalId: string) => {
      if (preferidesDisabled) return;
      track("preferida toggled", { saved: !isPreferida(externalId) });
      togglePreferida(externalId);
    },
    [preferidesDisabled, isPreferida, togglePreferida],
  );

  const trackedTogglePreferides = useCallback(() => {
    track("preferides visibility toggled", { visible: !showPreferides });
    togglePreferides();
  }, [showPreferides, togglePreferides]);

  // Live bus prediction runs for every selected line, independent of any open
  // stop. Lifted here so both the map markers and the stop drawer read one source
  // (aggregated positions + per-line status).
  const liveBuses = useLineBuses(selectedRoutes, isBusLocationEnabled);

  const isDesktop = useIsDesktop();

  const [snap, setSnap] = useState<number | string | null>(DEFAULT_SNAP);

  const isAtPeek = snap === PEEK_SNAP;
  const sheetSnap =
    !isDesktop && selectedStopId ? (snapName(snap) ?? null) : null;
  const peekDrawer = useCallback(() => setSnap(PEEK_SNAP), []);

  // Read through a ref so the function never changes: it is in the context, and
  // depending on `snap` would render every consumer each time the sheet settles.
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const stepDrawerSnap = useCallback(
    (delta: number) => {
      const snap = snapRef.current;
      const index = snap === null ? -1 : SNAP_POINTS.indexOf(snap);
      if (index === -1) return;
      const target = index + delta;
      // Pushing down at the floor is a dismissal, not a no-op — the same thing
      // dragging the sheet itself down from the peek does.
      if (target < 0) {
        requestCloseStop();
        return;
      }
      setSnap(SNAP_POINTS[Math.min(target, SNAP_POINTS.length - 1)] ?? snap);
    },
    [requestCloseStop],
  );

  // The other half of the same gesture: a drag down on the sheet itself. vaul
  // refuses to move the sheet below its first snap while `dismissible` is
  // false, so the drag never reaches its release logic and this reads it
  // directly.
  const dismissDrag = useDrawerDismissDrag({
    enabled: isAtPeek,
    onDismiss: requestCloseStop,
  });

  // Memoized, or every state change in this provider, the sheet settling at a new
  // height among them, would render every consumer.
  const value = useMemo<BusFinderValue>(
    () => ({
      routes,
      stops,
      selectedRoutes,
      isLoadingStops,
      stopsError,
      retryStops,
      toggleRoute,
      isRouteSelected,
      activeRouteCodes,
      selectStop,
      requestCloseStop,
      stepDrawerSnap,
      peekDrawer,
      debouncedSearchQuery: debouncedQuery,
      selectedStopId,
      isBusLocationEnabled,
      preferidesStops,
      pinColorOf,
      preferidesCount: preferidesIds.length,
      showPreferides,
      togglePreferides: trackedTogglePreferides,
      isPreferida,
      togglePreferida: trackedTogglePreferida,
      preferidesDisabled,
      clearPreferides,
    }),
    [
      routes,
      stops,
      selectedRoutes,
      isLoadingStops,
      stopsError,
      retryStops,
      toggleRoute,
      isRouteSelected,
      activeRouteCodes,
      selectStop,
      requestCloseStop,
      stepDrawerSnap,
      peekDrawer,
      debouncedQuery,
      selectedStopId,
      isBusLocationEnabled,
      preferidesStops,
      pinColorOf,
      preferidesIds.length,
      showPreferides,
      trackedTogglePreferides,
      isPreferida,
      trackedTogglePreferida,
      preferidesDisabled,
      clearPreferides,
    ],
  );

  // Closing the drawer clears `selectedStopId` in the same tick the drawer
  // starts its exit animation, so rendering the contents from it slid an empty
  // sheet off the screen. Holding the last stop keeps the timetable on screen
  // until the animation is done; `open` still follows the real selection.
  const lastStopIdRef = useRef<string | null>(initialStopId);
  if (selectedStopId) lastStopIdRef.current = selectedStopId;
  const drawerStopId = lastStopIdRef.current;

  // A stop opened while the sheet was parked at the peek would otherwise show
  // its timetable off-screen. Every new selection starts at the middle snap.
  useEffect(() => {
    if (selectedStopId) {
      setSnap(DEFAULT_SNAP);
      setClosing(false);
    }
  }, [selectedStopId]);

  // `requestCloseStop` only raises the flag; this is what turns it into a close,
  // so nothing can set `closing` without the drawer shutting.
  useEffect(() => {
    if (closing) setSelectedStopId(null);
  }, [closing]);

  // Both go on the root as CSS state: the storage notice reads `--map-bottom`
  // from outside the map, and the controls that hide behind the sheet do it with
  // a `data-sheet` selector, so a snap renders nothing but the sheet itself.
  useEffect(() => {
    if (!sheetSnap) return;
    const { dataset } = document.documentElement;
    dataset.sheet = sheetSnap;
    return () => {
      delete dataset.sheet;
    };
  }, [sheetSnap]);

  const isSheetOpen = sheetSnap !== null;
  useEffect(() => {
    if (!isSheetOpen) return;
    const { style } = document.documentElement;
    style.setProperty("--map-bottom", PEEK_SNAP);
    return () => {
      style.removeProperty("--map-bottom");
    };
  }, [isSheetOpen]);

  return (
    <BusFinderContext.Provider value={value}>
      <LiveBusesContext.Provider value={liveBuses}>
        <SearchQueryContext.Provider value={search}>
          {children}
        </SearchQueryContext.Provider>
        {/*
        Mounted only where it is the right shape. From `lg` the timetable is a
        floating panel in the map's left column (`components/map/index.tsx`),
        and every piece of machinery below — the snap points, the two-state
        `dismissible` flag, the hold-through-exit ref — answers a question a
        sheet asks and a panel does not.
      */}
        {!isDesktop && (
          <Drawer
            open={!!selectedStopId}
            onOpenChange={(isOpen) => {
              if (!isOpen) setSelectedStopId(null);
            }}
            dismissible={closing}
            snapPoints={SNAP_POINTS}
            activeSnapPoint={snap}
            setActiveSnapPoint={(value) => {
              setSnap(value);
              const name = snapName(value);
              if (name) track("drawer snapped", { snap: name });
            }}
            // The sheet has no field of its own. Left on, vaul resizes it for the
            // keyboard that the map's search field opens behind it.
            repositionInputs={false}
            // The peek snap is only worth having if the map behind it still works,
            // which rules out the scrim, the focus trap and dismiss-on-outside.
            modal={false}
          >
            <DrawerContent
              {...dismissDrag}
              overlay={false}
              handleClassName="bg-muted-foreground/40 mt-2 h-1 w-9"
              // Full height, and the top snap is what leaves the strip of map
              // above it. vaul translates the sheet down from the top of the
              // window, so a shorter element makes a pixel snap come up short by
              // exactly the gap.
              //
              // Same variant prefix as the base `max-h-[80vh]` on purpose: an
              // unprefixed utility is a different group to tailwind-merge and would
              // not override it.
              className="h-full data-[vaul-drawer-direction=bottom]:mt-0 data-[vaul-drawer-direction=bottom]:max-h-full"
              // A tap on the map is a tap on the map — panning it, or picking
              // another pin, must not throw the open stop away.
              onPointerDownOutside={(e) => e.preventDefault()}
              onInteractOutside={(e) => e.preventDefault()}
              // Radix raises this before it closes, which is one event too late to
              // flip `dismissible` — so take the close over: refuse Radix's, and
              // let the flag drive it on the next render.
              onEscapeKeyDown={(e) => {
                e.preventDefault();
                requestCloseStop();
              }}
            >
              {drawerStopId && <StopDetails externalId={drawerStopId} />}
            </DrawerContent>
          </Drawer>
        )}
      </LiveBusesContext.Provider>
    </BusFinderContext.Provider>
  );
};

export const useBusFinder = () => {
  const context = useContext(BusFinderContext);
  if (!context) {
    throw new Error("useBusFinder must be used within a BusFinderProvider");
  }
  return context;
};
