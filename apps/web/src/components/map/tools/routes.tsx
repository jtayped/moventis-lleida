import React, { useMemo } from "react";
import { Badge } from "../../ui/badge";
import { Plus, Check, Star } from "lucide-react";
import { useBusFinder, useSearchQuery } from "@/context/buses";
import { ScrollArea, ScrollBar } from "../../ui/scroll-area";
import { getContrastTextColor } from "@/lib/contrast";
import { useLang } from "@/i18n/lang-context";
import { mapCopy } from "@/i18n/copy/map";

const codeOrder = (code: string) => {
  const n = parseInt(code, 10);
  return isNaN(n) ? Infinity : n;
};

const sortByCodes = (a: { code: string }, b: { code: string }) => {
  const diff = codeOrder(a.code) - codeOrder(b.code);
  return diff !== 0 ? diff : a.code.localeCompare(b.code);
};

const Divider = () => (
  <li
    className="bg-border mx-0.5 w-px shrink-0 self-stretch"
    aria-hidden="true"
  />
);

/**
 * The saved stops, standing in the line strip as one more toggle. Same shape and
 * same position as a line badge, because it does the same job — put a set of stops
 * on the map, or take it off.
 *
 * What it deliberately doesn't share is the colour system. A line badge holds its
 * code; this holds a star. That shape difference is what separates it at a glance,
 * and it has to be, because line 1's own colour is `#FFFF18` and sits a few chips
 * to the right — no shade of gold would win that argument on hue alone.
 *
 * No caption, so the footprint matches a line badge exactly. The word would make
 * the one non-line entry the widest thing in a strip that has to stay scannable,
 * and the star is already the drawer's own control — whoever put a stop here has
 * met it.
 */
const PreferidesBadge = () => {
  const { showPreferides, togglePreferides } = useBusFinder();
  const t = mapCopy[useLang()].routes;
  const label = showPreferides ? t.hideSaved : t.showSaved;

  return (
    // A real `button` via `asChild`, not the bare `span` the line badges settle for.
    // Dropping the caption left no text node at all, so without this the control
    // would be absent from the accessibility tree rather than merely unlabelled —
    // and `aria-pressed` only means anything on something that is really a button.
    // `badgeVariants` already styles a `focus-visible` ring for precisely this.
    <Badge
      asChild
      variant={showPreferides ? "default" : "outline"}
      className="cursor-pointer gap-1.5 px-2.5 py-1.5"
    >
      <button
        type="button"
        onClick={togglePreferides}
        aria-pressed={showPreferides}
        aria-label={label}
        title={label}
      >
        {showPreferides ? <Check /> : <Plus />}
        <span className="flex size-5 items-center justify-center rounded-sm bg-amber-400 text-zinc-900">
          <Star size={12} className="fill-current" />
        </span>
      </button>
    </Badge>
  );
};

/** Its own component so that typing renders this line and not every badge. */
const SelectHint = () => {
  const t = mapCopy[useLang()].routes;
  const [searchQuery] = useSearchQuery();
  if (searchQuery) return null;
  return (
    <p className="text-foreground md:text-muted-foreground mt-1 text-xs">
      {t.selectHint}
    </p>
  );
};

const BusRoutes = () => {
  const t = mapCopy[useLang()].routes;
  const {
    routes,
    isRouteSelected,
    toggleRoute,
    selectedRoutes,
    activeRouteCodes,
    preferidesCount,
    showPreferides,
  } = useBusFinder();

  const activeSet = useMemo(
    () => new Set(activeRouteCodes),
    [activeRouteCodes],
  );

  const { selected, unselected, unavailable } = useMemo(() => {
    const selected = [];
    const unselected = [];
    const unavailable = [];
    for (const r of routes) {
      const isActive = activeSet.size === 0 || activeSet.has(r.code);
      if (!isActive) {
        unavailable.push(r);
      } else if (isRouteSelected(r.code)) {
        selected.push(r);
      } else {
        unselected.push(r);
      }
    }
    selected.sort(sortByCodes);
    unselected.sort(sortByCodes);
    unavailable.sort(sortByCodes);
    return { selected, unselected, unavailable };
  }, [routes, activeSet, isRouteSelected]);

  // A real `button` via `asChild`, like `PreferidesBadge`. As a bare `Badge`
  // these were `span`s with an `onClick`: unreachable by keyboard, absent from
  // the accessibility tree, and with nothing to announce their selected state.
  const renderBadge = (r: (typeof routes)[number], isActive: boolean) => {
    const isSelected = isRouteSelected(r.code);
    const label = t.toggleLine(isSelected, r.code, isActive);
    return (
      <li key={r.id}>
        <Badge
          asChild
          variant={isSelected ? "default" : "outline"}
          className="cursor-pointer gap-1.5 px-2.5 py-1.5 transition-opacity"
          style={!isActive ? { opacity: 0.4 } : undefined}
        >
          <button
            type="button"
            onClick={() => toggleRoute(r.code)}
            aria-pressed={isSelected}
            aria-label={label}
            title={!isActive ? t.offHours : undefined}
          >
            {isSelected ? <Check /> : <Plus />}
            <span
              style={{
                backgroundColor: r.color,
                color: getContrastTextColor(r.color),
                filter: !isActive ? "grayscale(1)" : undefined,
              }}
              className="flex size-5 items-center justify-center rounded-sm text-[11px] font-semibold"
            >
              {r.code}
            </span>
          </button>
        </Badge>
      </li>
    );
  };

  return (
    <>
      <div className="relative">
        <ScrollArea className="pb-3">
          <ol className="flex gap-1" aria-label={t.list}>
            {/* Leftmost and outside the code sort — it has no code to sort by, and
                it is the one entry here that belongs to the person, not the network. */}
            {preferidesCount > 0 && (
              <>
                <li>
                  <PreferidesBadge />
                </li>
                <Divider />
              </>
            )}
            {selected.map((r) => renderBadge(r, true))}
            {selected.length > 0 && unselected.length > 0 && <Divider />}
            {unselected.map((r) => renderBadge(r, true))}
            {(selected.length > 0 || unselected.length > 0) &&
              unavailable.length > 0 && <Divider />}
            {unavailable.map((r) => renderBadge(r, false))}
          </ol>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
        <div
          className="md:from-card pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-transparent to-transparent"
          aria-hidden="true"
        />
      </div>
      {/* Suppressed once saved stops are on the map: telling someone to select a
          line to see stops, while their own stops sit pinned behind the card,
          reads as the app having lost track of them. */}
      {selectedRoutes.length === 0 &&
        !(showPreferides && preferidesCount > 0) && <SelectHint />}
    </>
  );
};

export default BusRoutes;
