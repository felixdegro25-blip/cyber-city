// Event-driven dispatch. Pure: a bounded queue of state-change events. When an event is pushed the caller may run a follow-up
// execution immediately instead of waiting for the next 30-minute heartbeat cron. Dedupes identical pending events.
export type EventKind = "TASK_DONE" | "TASK_BLOCKED" | "TASK_CLAIMED" | "INCIDENT_OPENED" | "EXAM_RESULT" | "ERROR_RECORDED";
export interface CityEvent { kind: EventKind; key: string; tick: number; }
export interface EventQueue { items: CityEvent[]; dropped: number; }
export const MAX_QUEUE = 200;
// Events that justify an immediate follow-up run. Others wait for the scheduled cron.
export const IMMEDIATE_KINDS: EventKind[] = ["TASK_DONE", "TASK_BLOCKED", "INCIDENT_OPENED", "EXAM_RESULT", "ERROR_RECORDED"];

export function emptyQueue(): EventQueue { return { items: [], dropped: 0 }; }

// Adds an event. A duplicate (same kind and key) already pending is ignored. When full, the oldest event is dropped and counted.
export function push(q: EventQueue, ev: CityEvent): EventQueue {
  if (q.items.some((x) => x.kind === ev.kind && x.key === ev.key)) return q;
  const items = q.items.concat([ev]);
  if (items.length <= MAX_QUEUE) return { items, dropped: q.dropped };
  return { items: items.slice(items.length - MAX_QUEUE), dropped: q.dropped + (items.length - MAX_QUEUE) };
}

export function shouldDispatchNow(q: EventQueue): boolean {
  return q.items.some((x) => IMMEDIATE_KINDS.indexOf(x.kind) !== -1);
}

// Drains the queue. Returns the events in arrival order and an empty queue.
export function drain(q: EventQueue): { events: CityEvent[]; queue: EventQueue } {
  return { events: q.items.slice(), queue: { items: [], dropped: q.dropped } };
}

// Real-time dispatch. Each TASK_DONE completion is queued by its task id, so a completion is never lost between cron runs.
// dispatchCompletions drains the queue when an immediate kind is pending and returns the batch for one follow-up run.
// The cron (30-min platform limit) remains the fallback; this only adds an immediate path. Pure: inputs are not mutated.
export function recordCompletion(q: EventQueue, taskId: string, tick: number): EventQueue {
  return push(q, { kind: "TASK_DONE", key: taskId, tick });
}

export function dispatchCompletions(q: EventQueue): { run: boolean; batch: CityEvent[]; queue: EventQueue } {
  if (!shouldDispatchNow(q)) return { run: false, batch: [], queue: q };
  const { events, queue } = drain(q);
  return { run: true, batch: events.filter((e) => IMMEDIATE_KINDS.indexOf(e.kind) !== -1), queue };
}
