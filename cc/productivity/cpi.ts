// City Productivity Index (CPI): six metrics computed from the Phase 1 city state, plus a history ledger.
// Pure computation plus an append-only ledger. Each metric is in [0, 1]; CPI is their weighted mean.
// Metrics: quality (share of tasks passing review without reopen), progress (share of tasks reaching DONE),
// practical value (share of completed tasks tied to an active project), saved time (idle share recovered by useful work),
// knowledge gain (documentation and verification events), and error rate (inverted: 1 minus fixes per completed task).
import type { CityState } from "../state/schema.ts";

export const CPI_WEIGHTS = { quality: 0.25, progress: 0.2, practicalValue: 0.2, savedTime: 0.15, knowledgeGain: 0.1, errorRate: 0.1 } as const;
export type CpiMetric = keyof typeof CPI_WEIGHTS;

export interface CpiMetrics { quality: number; progress: number; practicalValue: number; savedTime: number; knowledgeGain: number; errorRate: number; }
export interface CpiSnapshot { tick: number; cpi: number; metrics: CpiMetrics; computedFrom: { tasks: number; events: number; agents: number }; }

export function clamp01(v: number): number { return Math.min(1, Math.max(0, v)); }

// Ratio that is defined as 0 when the denominator is 0, and 1 when no work has been assessed (so a fresh city is not penalised).
function ratio(num: number, den: number, emptyValue: number): number {
  return den === 0 ? emptyValue : clamp01(num / den);
}

// Compute the six metrics from a city state. Deterministic and side-effect free.
export function computeMetrics(s: CityState): CpiMetrics {
  const tasks = s.tasks;
  const done = tasks.filter((t) => t.status === "DONE").length;
  const reviewed = s.events.filter((e) => e.kind === "REVIEW_PASS" || e.kind === "REVIEW_FAIL").length;
  const passed = s.events.filter((e) => e.kind === "REVIEW_PASS").length;
  const issues = s.events.filter((e) => e.kind === "OPEN_ISSUE" || e.kind === "REVIEW_FAIL").length;
  const fixes = s.events.filter((e) => e.kind === "FIX").length;
  const reopens = s.events.filter((e) => e.kind === "REOPEN").length;
  const activeProjects = new Set(s.projects.filter((p) => p.status === "ACTIVE").map((p) => p.id));
  const onActive = tasks.filter((t) => activeProjects.has(t.projectId)).length;
  const doneOnActive = tasks.filter((t) => t.status === "DONE" && activeProjects.has(t.projectId)).length;
  const knowledge = s.events.filter((e) => e.kind === "DOC" || e.kind === "VERIFY" || e.kind === "RESEARCH" || e.kind === "REFACTOR").length;
  const idle = s.events.filter((e) => e.kind === "IDLE").length;
  const usefulWhenIdle = s.events.filter((e) => e.kind === "IDLE_WORK").length;
  const agents = s.agents.length;

  return {
    quality: ratio(passed - reopens, reviewed, 1),
    progress: ratio(done, tasks.length, 0),
    practicalValue: ratio(doneOnActive, onActive, 0),
    savedTime: ratio(usefulWhenIdle, idle, 1),
    knowledgeGain: ratio(knowledge, Math.max(1, agents), 0),
    errorRate: 1 - ratio(fixes + issues, Math.max(1, done + issues), 0),
  };
}

// Weighted CPI in [0, 1], rounded to 4 places.
export function cpiFrom(m: CpiMetrics): number {
  let v = 0;
  for (const k of Object.keys(CPI_WEIGHTS) as CpiMetric[]) v += CPI_WEIGHTS[k] * m[k];
  return Math.round(clamp01(v) * 10000) / 10000;
}

export function snapshot(s: CityState): CpiSnapshot {
  const metrics = computeMetrics(s);
  return { tick: s.tick, cpi: cpiFrom(metrics), metrics, computedFrom: { tasks: s.tasks.length, events: s.events.length, agents: s.agents.length } };
}

// Append-only history ledger. Entries are monotonic by tick, and an entry for a tick already recorded is refused.
export interface CpiLedger { version: number; entries: CpiSnapshot[]; }
export const CPI_LEDGER_VERSION = 1;

export class CpiError extends Error {}

export function emptyLedger(): CpiLedger { return { version: CPI_LEDGER_VERSION, entries: [] }; }

export function validateLedger(l: any): string[] {
  const errs: string[] = [];
  if (!l || typeof l !== "object") return ["ledger is not an object"];
  if (l.version !== CPI_LEDGER_VERSION) errs.push("version must be " + CPI_LEDGER_VERSION);
  if (!Array.isArray(l.entries)) return errs.concat(["entries must be an array"]);
  let lastTick = -1;
  l.entries.forEach((e: any, i: number) => {
    if (!e || !Number.isInteger(e.tick) || e.tick < 0) { errs.push("entry " + i + " tick invalid"); return; }
    if (e.tick <= lastTick) errs.push("entry " + i + " tick not strictly increasing");
    lastTick = e.tick;
    if (typeof e.cpi !== "number" || e.cpi < 0 || e.cpi > 1) errs.push("entry " + i + " cpi out of range");
    for (const k of Object.keys(CPI_WEIGHTS)) {
      const v = e.metrics && e.metrics[k];
      if (typeof v !== "number" || v < 0 || v > 1) errs.push("entry " + i + " metric " + k + " out of range");
    }
  });
  return errs;
}

// Record a snapshot. Returns the new ledger; refuses duplicate or out-of-order ticks.
export function record(l: CpiLedger, snap: CpiSnapshot): CpiLedger {
  const last = l.entries.length ? l.entries[l.entries.length - 1].tick : -1;
  if (snap.tick <= last) throw new CpiError("tick " + snap.tick + " is not after last recorded tick " + last);
  const next = { ...l, entries: [...l.entries, snap] };
  const errs = validateLedger(next);
  if (errs.length) throw new CpiError("ledger would be invalid: " + errs.join("; "));
  return next;
}

// Trend: change in CPI between the first and last entries (0 when there are fewer than 2 entries).
export function trend(l: CpiLedger): number {
  if (l.entries.length < 2) return 0;
  return Math.round((l.entries[l.entries.length - 1].cpi - l.entries[0].cpi) * 10000) / 10000;
}
