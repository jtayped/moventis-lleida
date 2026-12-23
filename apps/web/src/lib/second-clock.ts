/**
 * One clock for every countdown on screen. A timer each would mean a separate
 * render per countdown per second, all out of step with one another.
 */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

/** The current time in whole seconds. */
export const currentSecond = () => Math.floor(Date.now() / 1000);

function schedule() {
  // Aimed at the next whole second rather than a second from now: a tick that
  // drifts across the boundary would show one second twice and skip the next.
  timer = setTimeout(
    () => {
      schedule();
      for (const listener of listeners) listener();
    },
    1000 - (Date.now() % 1000),
  );
}

/** Calls `listener` as each second begins. Returns the unsubscribe. */
export function subscribeToSeconds(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) schedule();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) clearTimeout(timer);
  };
}
