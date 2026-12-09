// Persistence for Cyber-City state. Atomic save (write temp, then rename), validated load, and an idempotent tick.
// A tick is identified by tickId. Re-applying the same tickId is a no-op, so heartbeat retries and restarts are safe.
import { writeFileSync, readFileSync, existsSync, renameSync, mkdirSync } from "fs";
import { validateState, emptyState, type CityState, type EventRec } from "./schema.ts";

export class StoreError extends Error {}

export function saveState(path: string, state: CityState): void {
  const problems = validateState(state);
  if (problems.length) throw new StoreError("refusing to save invalid state: " + problems.join("; "));
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(state, null, 2));
  renameSync(tmp, path);
}

export function loadState(path: string): CityState {
  if (!existsSync(path)) return emptyState();
  let parsed: any;
  try { parsed = JSON.parse(readFileSync(path, "utf8")); } catch (e) { throw new StoreError("state file is not valid JSON: " + path); }
  const problems = validateState(parsed);
  if (problems.length) throw new StoreError("state file failed validation: " + problems.join("; "));
  return parsed as CityState;
}

export function appendEvent(s: CityState, kind: string, actor: string, detail: string): CityState {
  const seq = s.events.length ? s.events[s.events.length - 1].seq + 1 : 1;
  const ev: EventRec = { seq, tick: s.tick, kind, actor, detail };
  return { ...s, events: [...s.events, ev] };
}

// Pure tick: advances the tick counter once per tickId. Repeating a tickId returns the state unchanged.
export function applyTick(s: CityState, tickId: string, apply: (st: CityState) => CityState): { state: CityState; applied: boolean } {
  if (!tickId) throw new StoreError("tickId is required");
  if (s.lastTickId === tickId) return { state: s, applied: false };
  const next = apply({ ...s, tick: s.tick + 1, lastTickId: tickId });
  const problems = validateState(next);
  if (problems.length) throw new StoreError("tick produced invalid state: " + problems.join("; "));
  return { state: next, applied: true };
}

// Load, apply one idempotent tick, save. Returns whether a change was applied.
export function runTickOnFile(path: string, tickId: string, apply: (st: CityState) => CityState): { applied: boolean; tick: number } {
  const cur = loadState(path);
  const r = applyTick(cur, tickId, apply);
  if (r.applied) saveState(path, r.state);
  return { applied: r.applied, tick: r.state.tick };
}

export function ensureDir(path: string): void {
  const i = path.lastIndexOf("/");
  if (i > 0) mkdirSync(path.slice(0, i), { recursive: true });
}
