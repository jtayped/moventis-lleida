const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Rate limiter that gates on *dispatch* time, not completion.
 *
 * Tasks are started in the order `schedule()` was called, at most `ratePerSecond`
 * starts per second (≥ `intervalMs` between two starts), and then run
 * concurrently. Chaining on the previous task's completion instead — which is
 * what this used to do — collapses the limit to a serial queue: throughput
 * becomes 1/latency for the whole server process, and one slow (or hung)
 * response stalls every other visitor's request behind it.
 *
 * Ordering semantics: **starts** are FIFO within a lane; **settlement** is not.
 * Each returned promise settles when its own `fn` settles, so a fast call queued
 * behind a slow one still resolves first, and a rejection only rejects its own
 * caller — it never blocks or poisons the tasks queued after it.
 *
 * Three lanes, because FIFO alone is not enough once a feature can enqueue in
 * bulk. Work someone is *waiting on* — a stop drawer they just tapped, a line
 * they just selected — goes in `"high"` (the default, so every existing call
 * site keeps today's behaviour). A directions plan is waited on too, but asks
 * about a dozen stops at once; in `"high"` every one of them would sit in
 * front of the next drawer tap, so it goes in `"batch"`, which starts only
 * when no tap is waiting. Speculative work goes in `"low"` and only starts
 * when neither is.
 *
 * Without this, the map's next-bus prefetch put ~15 requests in front of the
 * next drawer tap, and 7 of 11 drawer opens took over three seconds — up to
 * 8.9 s — for a feature whose whole purpose is a glanceable number. A cap on
 * how much the prefetch enqueues cannot fix that on its own: the requests are
 * legitimate, they just must never be the reason someone waits.
 *
 * `"low"` can be starved indefinitely by sustained `"high"` or `"batch"`
 * traffic. That is the intended trade: the thing starved is a pin that shows
 * no time for a while, and it is retried on the caller's own timer. A starved
 * `"batch"` request is a plan that falls back to an older listing or the
 * timetable once its deadline passes (`lib/directions/live-plan.ts`).
 */
export type QueuePriority = "high" | "batch" | "low";

/**
 * A priority that can still be raised. Every request scheduled with the same
 * ticket moves together, see {@link ThrottledQueue.promote}.
 */
export interface QueueTicket {
  priority: QueuePriority;
}

const RANK: Record<QueuePriority, number> = { high: 0, batch: 1, low: 2 };

interface Task {
  ticket: QueueTicket;
  start: () => void;
}

export class ThrottledQueue {
  private readonly intervalMs: number;
  private readonly lanes: Record<QueuePriority, Task[]> = {
    high: [],
    batch: [],
    low: [],
  };
  /** Earliest timestamp at which the next task may start. */
  private nextStartTime = 0;
  private dispatching = false;

  constructor(ratePerSecond: number) {
    this.intervalMs = 1000 / ratePerSecond;
  }

  schedule<T>(
    fn: () => Promise<T>,
    priority: QueuePriority | QueueTicket = "high",
  ): Promise<T> {
    const ticket = typeof priority === "string" ? { priority } : priority;
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        // Settle the caller from the task itself, so the dispatch loop never
        // awaits `fn` and the next start is not held back by this one.
        try {
          void Promise.resolve(fn()).then(resolve, reject);
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      this.lanes[ticket.priority].push({ ticket, start });
      void this.dispatch();
    });
  }

  /**
   * Raises the ticket's priority, for when someone now waits on work queued as
   * speculative. Its queued request joins the back of the higher lane; a
   * started one is unaffected. Never lowers.
   */
  promote(ticket: QueueTicket, priority: QueuePriority): void {
    if (RANK[priority] >= RANK[ticket.priority]) return;
    const lane = this.lanes[ticket.priority];
    const moved = lane.filter((task) => task.ticket === ticket);
    this.lanes[ticket.priority] = lane.filter((task) => task.ticket !== ticket);
    this.lanes[priority].push(...moved);
    ticket.priority = priority;
  }

  private async dispatch(): Promise<void> {
    if (this.dispatching) return;
    this.dispatching = true;
    try {
      while (
        this.lanes.high.length > 0 ||
        this.lanes.batch.length > 0 ||
        this.lanes.low.length > 0
      ) {
        const wait = this.nextStartTime - Date.now();
        if (wait > 0) await sleep(wait);
        // Re-read the lanes *after* the wait: something high-priority may have
        // arrived while this slot was ticking down, and it should take the slot
        // rather than watch a speculative fetch take it.
        const task =
          this.lanes.high.shift() ??
          this.lanes.batch.shift() ??
          this.lanes.low.shift();
        if (!task) break;
        // Anchor on `now` when the queue has been idle, so an idle period does
        // not bank credit for a burst of immediate starts.
        this.nextStartTime =
          Math.max(Date.now(), this.nextStartTime) + this.intervalMs;
        task.start();
      }
    } finally {
      this.dispatching = false;
    }
  }
}

/** Global 5 req/s gate for all outbound Moventis API calls. */
export const moventisQueue = new ThrottledQueue(5);
