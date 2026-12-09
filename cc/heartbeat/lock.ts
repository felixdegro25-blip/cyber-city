// Single-writer lock for the heartbeat. Uses an atomic mkdir, which fails if the lock exists, so two runners cannot both tick.
// A lock older than staleMs is treated as left behind by a crashed run and is taken over. The owner's pid and start time are recorded.
import { mkdirSync, rmSync, existsSync, readFileSync, writeFileSync } from "fs";

export interface LockInfo { pid: number; startedAt: number; }

export class LockError extends Error {}

export function readLock(dir: string): LockInfo | null {
  const f = dir + "/owner.json";
  if (!existsSync(f)) return null;
  try { return JSON.parse(readFileSync(f, "utf8")) as LockInfo; } catch (e) { return { pid: -1, startedAt: 0 }; }
}

// Returns true when the lock was acquired. Returns false when a live (not stale) lock is held.
// Staleness is judged on the wall clock (Date.now), never a caller-supplied time, so a caller cannot make a live lock look stale.
export function acquire(dir: string, pid: number, _now: number, staleMs: number): boolean {
const wall = Date.now();
try {
mkdirSync(dir);
} catch (e) {
const cur = readLock(dir);
if (cur && wall - cur.startedAt < staleMs) return false;
// stale: take it over. Remove and retry once.
rmSync(dir, { recursive: true, force: true });
try { mkdirSync(dir); } catch (e2) { return false; }
}
writeFileSync(dir + "/owner.json", JSON.stringify({ pid, startedAt: wall }));
return true;
}

export function release(dir: string): void {
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}

export function isHeld(dir: string, now: number, staleMs: number): boolean {
  const cur = readLock(dir);
  return cur !== null && Date.now() - cur.startedAt < staleMs;
}
