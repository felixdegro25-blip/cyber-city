// Heartbeat runner: one slot = one integrated tick. Steps, in order, each guarded by the deadline:
//   1. integration loop (scheduler expires stale leases, grants leases, runtime advances steps; city and queue saved together)
//   2. productivity cycle (goals, generated tasks, idle work, CPI), saved through the same store
//   3. live snapshot published atomically to hud/live.json
// Idempotent per slot: a slot already ticked is a no-op. Crash-safe: every save is atomic and tickIds guard replays.
import { loadState, saveState, appendEvent } from "../state/store.ts";
import { validateState, type CityState } from "../state/schema.ts";
import * as Q from "../queue/queue.ts";
import { DEFAULT_CONFIG, type SchedulerConfig } from "../queue/scheduler.ts";
import { runIntegratedTick, type TickOutcome } from "../integration/loop.ts";
import { runCycle } from "../productivity/engine.ts";
import { buildLiveHud } from "../hud/export_live.ts";
import { createCity, tick as cityTick, type CityState as CityEngineState } from "../city/engine.ts";
import { buildCitizenRoster } from "../supervisor.ts";
import { createWorkforce } from "../city/workforce.ts";
import { publishSnapshot } from "./snapshot.ts";
import { slotStart, slotTickId, shouldRun } from "./schedule.ts";
import { readFileSync, existsSync, writeFileSync, renameSync } from "fs";

// Cohort lookup for the HUD roster: citizen id -> Zulassung and build team. Empty when cohort.json is absent.
export function loadCohortLookup(path: string): { [id: string]: { zulassung: string; team: string | null } } {
  if (!existsSync(path)) return {};
  const c = JSON.parse(readFileSync(path, "utf8"));
  const out: { [id: string]: { zulassung: string; team: string | null } } = {};
  for (const m of c.members ?? []) {
    out[m.citizenId] = { zulassung: m.permit === "INTERIM_WORK_PERMIT" ? "INTERIM_WORK_PERMIT" : "KEINE", team: m.team ?? null };
  }
  return out;
}

export interface Paths { city: string; queue: string; snapshot: string; cursor: string; civic: string; cohort?: string; }

export class TimeoutError extends Error {}

export interface RunOptions {
  now: number;                 // epoch ms for this run
  deadlineMs: number;          // epoch ms after which no further step may start
  cfg?: SchedulerConfig;
  shouldStop?: () => boolean;  // set by the shutdown handler; checked between steps
}

export interface RunResult {
  ran: boolean;
  reason: string;              // "ticked" | "already ticked this slot" | "stopped" | "timeout"
  slot: number;
  outcome: TickOutcome | null;
  snapshotPublished: boolean;
}

function readCursor(path: string): number | null {
  try {
    if (!existsSync(path)) return null;
    const v = JSON.parse(readFileSync(path, "utf8"));
    return typeof v.lastSlot === "number" ? v.lastSlot : null;
  } catch (e) { return null; }
}

function writeCursor(path: string, slot: number): void {
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify({ lastSlot: slot }));
  renameSync(tmp, path);
}

function guard(opts: RunOptions, step: string): void {
  if (opts.shouldStop && opts.shouldStop()) throw new TimeoutError("stopped before " + step);
  if (Date.now() > opts.deadlineMs) throw new TimeoutError("deadline exceeded before " + step);
}

// Runs one heartbeat slot. Throws TimeoutError when stopped or past deadline; the cursor is only advanced on success.
export function runHeartbeatOnce(paths: Paths, opts: RunOptions): RunResult {
  const slot = slotStart(opts.now);
  const last = readCursor(paths.cursor);
  if (!shouldRun(opts.now, last)) {
    return { ran: false, reason: "already ticked this slot", slot, outcome: null, snapshotPublished: false };
  }
  guard(opts, "load");
  const city: CityState = loadState(paths.city);
  const queue = Q.loadQueue(paths.queue);

  guard(opts, "integration tick");
  const tickId = slotTickId(slot);
  const r = runIntegratedTick(city, queue, tickId, slot, opts.cfg ?? DEFAULT_CONFIG);
  if (!r.outcome.applied) {
    // Same slot already applied by an earlier run that crashed before writing the cursor. Advance the cursor and stop.
    writeCursor(paths.cursor, slot);
    return { ran: false, reason: "already ticked this slot", slot, outcome: r.outcome, snapshotPublished: false };
  }
  if (validateState(r.city).length) throw new Error("integrated tick produced invalid city state");
  saveState(paths.city, r.city);
  Q.saveQueue(paths.queue, r.queue);

  guard(opts, "productivity cycle");
  const cyc = runCycle(r.city, {});
  let after: CityState = cyc.state;
  after = appendEvent(after, "HEARTBEAT", "system", tickId);
  if (validateState(after).length) throw new Error("productivity cycle produced invalid city state");
  saveState(paths.city, after);

  guard(opts, "civic tick");
  const civic = loadCivic(paths.civic);
  const hour = Number(new Date(slot).toLocaleString("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }));
  const rep = cityTick(civic, hour);
  if (!rep.balanced) throw new Error("ledger imbalance at civic tick " + rep.state.tick);
  saveCivic(paths.civic, rep.state);

  guard(opts, "snapshot");
  const cohort = loadCohortLookup(paths.cohort ?? "/workspace/user/cc/civic/cohort.json");
  const snap = JSON.stringify(buildLiveHud(rep.state as any, new Date(slot), cohort), null, 2);
  publishSnapshot(paths.snapshot, snap);

  // The cursor is written last. A crash before this point leaves the slot unrecorded, and the replay guard above prevents a double tick.
  writeCursor(paths.cursor, slot);
  return { ran: true, reason: "ticked", slot, outcome: r.outcome, snapshotPublished: true };
}

// Civic (city engine) state for the HUD: roster, D4 ledger, D9 workforce. Created from the seed roster on first run.
function loadCivic(path: string): CityEngineState {
if (!existsSync(path)) return createCity(buildCitizenRoster(200));
const v = JSON.parse(readFileSync(path, "utf8"));
if (typeof v.tick !== "number" || !Array.isArray(v.roster) || !v.ledger || !Array.isArray(v.incidents)) throw new Error("civic state failed validation");
return { tick: v.tick, roster: v.roster, ledger: v.ledger, incidents: v.incidents, workforce: v.workforce ?? createWorkforce(v.roster) };
}
function saveCivic(path: string, st: CityEngineState): void {
const tmp = path + ".tmp";
writeFileSync(tmp, JSON.stringify(st));
renameSync(tmp, path);
}
