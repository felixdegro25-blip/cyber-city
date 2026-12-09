// Heartbeat process entry: acquires the single-writer lock, runs one slot with a timeout, handles SIGINT/SIGTERM by stopping between steps,
// releases the lock in a finally block, and exits. Run it on a schedule (cron or a 15 minute loop) with: js-exec /workspace/user/cc/heartbeat/main.ts
import { acquire, release } from "./lock.ts";
import { runHeartbeatOnce, type Paths, type RunResult } from "./runner.ts";
import { msUntilNextSlot } from "./schedule.ts";

export const BASE = "/workspace/user/cc";
export const PATHS: Paths = {
  city: BASE + "/state/city.json",
  queue: BASE + "/queue/queue.json",
  snapshot: BASE + "/hud/live.json",
  cursor: BASE + "/heartbeat/cursor.json",
  civic: BASE + "/heartbeat/civic.json",
};
export const LOCK_DIR = BASE + "/heartbeat/run.lock";
export const STALE_LOCK_MS = 10 * 60 * 1000;   // a lock older than 10 minutes belongs to a dead run
export const TICK_TIMEOUT_MS = 4 * 60 * 1000;  // one slot must finish within 4 minutes

let stopRequested = false;
export function requestStop(): void { stopRequested = true; }

// One guarded run. Returns the result, or an error description. Always releases the lock.
export function runGuarded(now: number, pid: number, paths: Paths = PATHS, lockDir: string = LOCK_DIR): { ok: boolean; result: RunResult | null; error: string | null } {
  if (!acquire(lockDir, pid, now, STALE_LOCK_MS)) return { ok: false, result: null, error: "another heartbeat holds the lock" };
  try {
    const result = runHeartbeatOnce(paths, { now, deadlineMs: Date.now() + TICK_TIMEOUT_MS, shouldStop: () => stopRequested });
    return { ok: true, result, error: null };
  } catch (e: any) {
    return { ok: false, result: null, error: String(e && e.message) };
  } finally {
    release(lockDir);
  }
}

export async function automation(): Promise<string | null> {
  const r = runGuarded(Date.now(), 1);
  if (!r.ok) throw new Error("heartbeat failed: " + r.error);
  return r.result && r.result.ran ? "heartbeat slot " + r.result.slot + " ticked" : null;
}

export { msUntilNextSlot };
