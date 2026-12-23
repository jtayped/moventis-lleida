"use client";

import { useCallback, useRef, useState } from "react";

import { track } from "@/lib/analytics";
import type { NavPanel, NavSource } from "@/lib/analytics";

export type { NavPanel, NavSource };

export interface NavPanelState {
  isOpen: (panel: NavPanel) => boolean;
  open: (panel: NavPanel, source: NavSource) => void;
  close: () => void;
  /**
   * Closes only the destinations that share the desktop column's content slot
   * with the stop timetable. Settings never competes for that slot — it is a
   * sheet over the whole layout — so selecting a stop must not tear it down.
   */
  dismissPanels: () => void;
}

/**
 * Which of the destinations that open over the map is showing: search or
 * settings. The línies and parades doors are not members; they are links to
 * pages (`/linies`, `/parades`) and leave the map rather than cover it.
 *
 * One value rather than a boolean per surface, so "only one at a time" is true
 * by construction instead of being maintained by effects that have to agree.
 *
 * The stop timetable is deliberately *not* a member. It is owned by
 * `selectedStopId` in `BusFinderContext`, it survives a destination opening
 * over it — the stop stays selected and stays pinned — and it is what the
 * desktop slot falls back to. Another member here would make "open search"
 * throw the open stop away.
 *
 * Deliberately not a context, either. Every consumer is a direct child of the
 * map shell, and the one that isn't — the settings gear, nested in the tools
 * card — is handled by mounting the settings surface once at the top and giving
 * the gear nothing but an `onClick`.
 *
 * Opening is tracked here and nowhere else, so a new entry point cannot forget
 * to report itself.
 */
export function useNavPanel(): NavPanelState {
  const [panel, setPanel] = useState<NavPanel | null>(null);

  // Every callback below is `[]`-stable, and reads the current panel through
  // this rather than through the closure.
  //
  // That is not a micro-optimisation, it is the fix for a real bug. These
  // functions are effect dependencies — the shell opens `search` from an effect
  // watching the debounced query — and a callback that changes identity on
  // every panel change re-runs that effect. Selecting a stop then closed the
  // search results and instantly reopened them, because the query was still
  // there and the effect fired again on the new identity. The stop was
  // unreachable while anything was typed.
  const panelRef = useRef<NavPanel | null>(null);
  const commit = useCallback((next: NavPanel | null) => {
    panelRef.current = next;
    setPanel(next);
  }, []);

  // Tracked here rather than inside a state updater: React runs an updater
  // twice under StrictMode, which would send every open event twice in
  // development and, on any future concurrent re-render, in production too.
  const open = useCallback(
    (next: NavPanel, source: NavSource) => {
      if (panelRef.current !== next)
        track("nav panel opened", { panel: next, source });
      commit(next);
    },
    [commit],
  );

  const close = useCallback(() => commit(null), [commit]);

  const dismissPanels = useCallback(() => {
    if (panelRef.current !== "settings") commit(null);
  }, [commit]);

  const isOpen = useCallback((next: NavPanel) => panel === next, [panel]);

  return {
    isOpen,
    open,
    close,
    dismissPanels,
  };
}
