import { formatTimeAgo } from "@/lib/time";
import { useEffect, useReducer, useState } from "react";
import { useLang } from "@/i18n/lang-context";
import { stopDetailsCopy } from "@/i18n/copy/stop-details";
import { LiveDot } from "@/components/map/stop-details/time-source-badge";

/**
 * Displays the "Updated X ago" message and auto-updates it, or says that the
 * live times are still loading.
 */
const LastUpdated = ({
  timestamp,
  awaitingLive,
}: {
  timestamp: number | null;
  awaitingLive: boolean;
}) => {
  const lang = useLang();
  const t = stopDetailsCopy[lang];
  const [, tick] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const interval = setInterval(tick, 5000);
    return () => clearInterval(interval);
  }, []);

  // Screen readers announce a change inside a status element, not the text it
  // mounts with, so it starts empty.
  const [announcement, setAnnouncement] = useState("");
  const loadStatus = awaitingLive
    ? t.header.awaitingLive
    : timestamp
      ? t.lastUpdated
      : "";
  useEffect(() => setAnnouncement(loadStatus), [loadStatus]);

  return (
    <>
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {awaitingLive ? (
        <span className="text-muted-foreground flex min-h-6 items-center gap-1.5 text-[11px]">
          <LiveDot />
          {t.header.awaitingLive}
        </span>
      ) : (
        timestamp && (
          <span className="text-muted-foreground text-[11px]">
            {t.lastUpdated} {formatTimeAgo(timestamp, lang)}
          </span>
        )
      )}
    </>
  );
};

export default LastUpdated;
