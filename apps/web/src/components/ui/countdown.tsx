import { useSyncExternalStore } from "react";
import { currentSecond, subscribeToSeconds } from "@/lib/second-clock";
import { formatCountdown } from "@/lib/time";
import { useLang } from "@/i18n/lang-context";

/**
 * A component that displays a live countdown for an arriving bus.
 */
const CountdownTimer = ({
  targetDate,
  compact = false,
}: {
  targetDate: Date;
  /** Short forms for tight spaces — see `formatRelativeTime`. */
  compact?: boolean;
}) => {
  const lang = useLang();
  // The text itself is the snapshot, so a bus an hour away renders once a
  // minute and not once a second.
  const text = () =>
    formatCountdown(
      Math.round(targetDate.getTime() / 1000) - currentSecond(),
      lang,
      { compact },
    );
  return <>{useSyncExternalStore(subscribeToSeconds, text, text)}</>;
};

export default CountdownTimer;
