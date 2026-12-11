// Auto Self-Heal (Module 1). Pure functions: watches claimed board tasks for hung states and repeated failures,
// then fallback-routes to an alternate squad or soft-resets the task to OPEN. APEX-locked tasks are never touched; they get an alert.
import { CATEGORIES, type BoardState, type BoardTask, type Category } from "../board/bulletin_board.ts";
import { analyse, type MonitorState } from "../monitor/error_monitor.ts";

export const SELF_HEAL_VERSION = 1;
export const DEFAULT_TIMEOUT_TICKS = 3;
export const DEFAULT_MAX_FAILURES = 3;
// Primary squad -> fallback squad. Squad names are configuration, not hardcoded in the logic.
export const DEFAULT_FALLBACK: Record<string, string> = { T2: "T6" };
// Categories that may never be reset or reassigned by this module (APEX-00 veto).
export const APEX_VETO_CATEGORIES: Category[] = ["DECREE", "TRIBUNAL_LEGAL", "REALLIFE_CALENDAR", "STATE_ARCH"];

export interface SquadRoster { name: string; members: string[]; }
export interface Outcome { taskId: string; tick: number; ok: boolean; }
export interface TaskHealth { consecutiveFailures: number; lastProgressTick: number; fallbackUsed: boolean; apexAlerted: boolean; }
export type HealAction = "SOFT_RESET" | "FALLBACK_ROUTE" | "APEX_ALERT" | "RUNTIME_RECOVERY";
export interface HealIncident { id: string; tick: number; taskId: string; fromSquad: string | null; toSquad: string | null; action: HealAction; reason: string; }
export interface HealState { version: number; seq: number; health: Record<string, TaskHealth>; incidents: HealIncident[]; }
export interface HealConfig { timeoutTicks: number; maxFailures: number; fallback: Record<string, string>; }
export interface HealResult { board: BoardState; heal: HealState; newIncidents: HealIncident[]; }

export function emptyHealState(): HealState { return { version: SELF_HEAL_VERSION, seq: 0, health: {}, incidents: [] }; }

export function defaultConfig(over: Partial<HealConfig> = {}): HealConfig {
  return {
    timeoutTicks: over.timeoutTicks ?? DEFAULT_TIMEOUT_TICKS,
    maxFailures: over.maxFailures ?? DEFAULT_MAX_FAILURES,
    fallback: over.fallback ?? DEFAULT_FALLBACK,
  };
}

// APEX-locked means the category is in the veto list or its permission is APEX_LOCKED. Either one blocks auto-heal.
export function isApexLocked(t: BoardTask): boolean {
  return APEX_VETO_CATEGORIES.indexOf(t.category) !== -1 || CATEGORIES[t.category].permission === "APEX_LOCKED" || t.scope === "CONSTITUTIONAL";
}

// Tasks that can be stuck: claimed or in progress. Other statuses have no running squad to heal.
const ACTIVE: BoardTask["status"][] = ["CLAIMED", "IN_PROGRESS"];

// Baseline for timeouts: the tick of the last board event for this task (its claim), so a claimed task that goes silent is caught.
function claimTick(board: BoardState, taskId: string, fallback: number): number {
  for (let i = board.log.length - 1; i >= 0; i--) if (board.log[i].taskId === taskId) return board.log[i].tick;
  return fallback;
}

function healthOf(h: HealState, t: BoardTask, tick: number, board: BoardState): TaskHealth {
  return h.health[t.id] ?? { consecutiveFailures: 0, lastProgressTick: claimTick(board, t.id, tick), fallbackUsed: false, apexAlerted: false };
}

// Records outcomes: success resets the consecutive-failure counter and marks progress; failure increments it.
// Outcomes for unknown tasks are ignored, so a stale report cannot crash the tick.
export function applyOutcomes(board: BoardState, heal: HealState, outcomes: Outcome[]): HealState {
  const known = new Set(board.tasks.map((t) => t.id));
  const health = { ...heal.health };
  for (const o of outcomes) {
    if (!known.has(o.taskId)) continue;
    const t = board.tasks.find((x) => x.id === o.taskId);
    if (!t) continue;
    const cur = healthOf({ ...heal, health }, t, o.tick, board);
    health[o.taskId] = o.ok
      ? { ...cur, consecutiveFailures: 0, lastProgressTick: o.tick }
      : { ...cur, consecutiveFailures: cur.consecutiveFailures + 1 };
  }
  return { ...heal, health };
}

function addIncident(heal: HealState, tick: number, taskId: string, fromSquad: string | null, toSquad: string | null, action: HealAction, reason: string): { heal: HealState; inc: HealIncident } {
  const seq = heal.seq + 1;
  const inc: HealIncident = { id: "HEAL-" + seq, tick, taskId, fromSquad, toSquad, action, reason };
  return { heal: { ...heal, seq, incidents: heal.incidents.concat([inc]) }, inc };
}

function boardLog(board: BoardState, taskId: string, kind: string, actor: string, tick: number): BoardState {
  const seq = board.log.length ? board.log[board.log.length - 1].seq + 1 : 1;
  return { ...board, log: board.log.concat([{ seq, tick, taskId, kind, actor }]) };
}

// Runs one self-heal pass. Applies outcomes, then checks every active task against the timeout and failure threshold.
export function healTick(input: { board: BoardState; heal: HealState; squads: SquadRoster[]; outcomes: Outcome[]; tick: number; config?: Partial<HealConfig> }): HealResult {
  const cfg = defaultConfig(input.config);
  let heal = applyOutcomes(input.board, input.heal, input.outcomes);
  let board = input.board;
  const newIncidents: HealIncident[] = [];

  for (const t of input.board.tasks) {
    if (ACTIVE.indexOf(t.status) === -1) continue;
    const h = healthOf(heal, t, input.tick, board);
    const hung = input.tick - h.lastProgressTick >= cfg.timeoutTicks;
    const repeated = h.consecutiveFailures >= cfg.maxFailures;
    if (!hung && !repeated) continue;
    const reason = (repeated ? "repeated failures (" + h.consecutiveFailures + ")" : "") + (repeated && hung ? "; " : "") + (hung ? "no progress for " + (input.tick - h.lastProgressTick) + " ticks" : "");

    // APEX veto: never reset or reassign. Raise one alert per task and leave the board untouched.
    if (isApexLocked(t)) {
      if (h.apexAlerted) continue;
      const r = addIncident(heal, input.tick, t.id, t.squad, null, "APEX_ALERT", "APEX-locked task stuck: " + reason + ". Manual intervention required.");
      heal = { ...r.heal, health: { ...r.heal.health, [t.id]: { ...h, apexAlerted: true } } };
      newIncidents.push(r.inc);
      continue;
    }

    const fbName = t.squad !== null ? cfg.fallback[t.squad] : undefined;
    const fb = fbName !== undefined ? input.squads.find((s) => s.name === fbName) : undefined;
    const canFallback = fb !== undefined && !h.fallbackUsed && fbName !== t.squad;

    if (canFallback && fb !== undefined) {
      // Fallback route: hand the task to the alternate squad, keep its status, and reset the health counters.
      const tasks = board.tasks.map((x) => (x.id === t.id ? { ...x, squad: fb.name, claimedBy: fb.members.slice() } : x));
      board = boardLog({ ...board, tasks }, t.id, "SELF_HEAL_FALLBACK", "SELF_HEAL", input.tick);
      const r = addIncident(heal, input.tick, t.id, t.squad, fb.name, "FALLBACK_ROUTE", reason);
      heal = { ...r.heal, health: { ...r.heal.health, [t.id]: { consecutiveFailures: 0, lastProgressTick: input.tick, fallbackUsed: true, apexAlerted: false } } };
      newIncidents.push(r.inc);
    } else {
      // Soft reset: back to OPEN and unclaimed, so any eligible routine squad can pick it up again.
      const tasks = board.tasks.map((x) => (x.id === t.id ? { ...x, status: "OPEN" as const, claimedBy: [], squad: null } : x));
      board = boardLog({ ...board, tasks }, t.id, "SELF_HEAL_RESET", "SELF_HEAL", input.tick);
      const r = addIncident(heal, input.tick, t.id, t.squad, null, "SOFT_RESET", reason);
      heal = { ...r.heal, health: { ...r.heal.health, [t.id]: { consecutiveFailures: 0, lastProgressTick: input.tick, fallbackUsed: h.fallbackUsed, apexAlerted: false } } };
      newIncidents.push(r.inc);
    }
  }
  return { board: { ...board, tick: input.tick }, heal, newIncidents };
}

// Runtime recovery (monitor loop). Recurring error fingerprints from error_monitor become RUNTIME_RECOVERY incidents, once per
// fingerprint. A recovery record is a hook for the caller: it names the module and fingerprint to re-run or inspect. It never
// touches board tasks, so it cannot change an APEX-locked item. Pure: returns new state, inputs are not mutated.
export const RUNTIME_RECOVERY_MIN_COUNT = 3;
export function recoverFromMonitor(input: { heal: HealState; monitor: MonitorState; tick: number }): { heal: HealState; newIncidents: HealIncident[] } {
  let heal = input.heal;
  const newIncidents: HealIncident[] = [];
  const seen = new Set(heal.incidents.filter((i) => i.action === "RUNTIME_RECOVERY").map((i) => i.taskId));
  const recurring = Object.values(input.monitor.groups).filter((g) => g.count >= RUNTIME_RECOVERY_MIN_COUNT);
  recurring.sort((a, b) => b.count - a.count || (a.fingerprint < b.fingerprint ? -1 : 1));
  for (const g of recurring) {
    const reason = "runtime fingerprint " + g.fingerprint + " in " + g.module + " (" + g.name + " x" + g.count + "): " + g.message;
    if (seen.has("RUNTIME-" + g.fingerprint)) continue;
    const r = addIncident(heal, input.tick, "RUNTIME-" + g.fingerprint, null, null, "RUNTIME_RECOVERY" as HealAction, reason);
    heal = r.heal;
    newIncidents.push(r.inc);
  }
  return { heal, newIncidents };
}

// Module hot spots for the recovery report. Read-only view on the monitor state.
export function runtimeHotspots(monitor: MonitorState): { module: string; count: number }[] {
  return analyse(monitor).topModules;
}
