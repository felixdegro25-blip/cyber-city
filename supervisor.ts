// Squad 01 / Team Alpha supervisor: decision engine, task delegation, comms logging, WWW exit gate, and simulation tick.
// Pure functions. No I/O, no timers. The HUD in index.html is a vanilla JS port of this file (same logic, same names);
// tests.ts runs the parity checks against this module.
//
// Agents:
//   Vance-01  LEAD        Lead Architect / Supervisor. Allocates tasks, supervises. Gets no build work.
//   Kora-02   VISITOR     Visitor / Code Reviewer. Inspects code, reports issues to Vance-01.
//   Cipher-03 PROBLEMER   Problemer / Bugfixer. Fixes reported bugs and blockers.
//   Torin-04  DEV         Dev 1 / Feature Builder.
//   Nyx-05    DEV         Dev 2 / Feature Builder.
//
// Task state machine:
//   QUEUED -> ASSIGNED -> IN_REVIEW -> DONE
//   IN_REVIEW -> ISSUE_OPEN -> FIXED -> IN_REVIEW
//   DONE -> ISSUE_OPEN (Vance-01 reopens low-quality work)

export type Role = "LEAD" | "VISITOR" | "PROBLEMER" | "DEV";
export type TaskStatus = "QUEUED" | "ASSIGNED" | "IN_REVIEW" | "ISSUE_OPEN" | "FIXED" | "DONE";

export const AGENTS: Record<string, { name: string; role: Role; title: string }> = {
  "vance-01": { name: "Vance-01", role: "LEAD", title: "Lead Architect / Supervisor" },
  "kora-02": { name: "Kora-02", role: "VISITOR", title: "Visitor / Code Reviewer" },
  "cipher-03": { name: "Cipher-03", role: "PROBLEMER", title: "Problemer / Bugfixer" },
  "torin-04": { name: "Torin-04", role: "DEV", title: "Dev 1 / Feature Builder" },
  "nyx-05": { name: "Nyx-05", role: "DEV", title: "Dev 2 / Feature Builder" },
};

export const LEAD = "vance-01";
export const VISITOR = "kora-02";
export const PROBLEMER = "cipher-03";
export const DEVS = ["torin-04", "nyx-05"];

export const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  QUEUED: ["ASSIGNED"],
  ASSIGNED: ["IN_REVIEW"],
  IN_REVIEW: ["DONE", "ISSUE_OPEN"],
  ISSUE_OPEN: ["FIXED"],
  FIXED: ["IN_REVIEW"],
  DONE: ["ISSUE_OPEN"],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TASK_TRANSITIONS[from].indexOf(to) !== -1;
}

export interface Task {
  id: string;
  title: string;
  dependsOn: string[];
  status: TaskStatus;
  developer: string | null;
  reviewer: string | null;
  fixer: string | null;
  qualityScore: number | null; // 0..100, set by the Visitor's review
  progress?: number;           // ticks of work done in the current phase (simulation only)
  fixes?: number;              // completed fix cycles (simulation only)
}

export interface SupervisorConfig {
  autoActivate: boolean;   // when false the pass only holds and reports
  activeAgents: string[];  // agents released to work
  minQualityScore: number; // DONE work below this is reopened
}

export type DecisionKind = "ASSIGN" | "REVIEW" | "ASSIGN_FIX" | "REOPEN" | "IDLE_REPORT" | "HOLD";

export interface Decision {
  kind: DecisionKind;
  taskId?: string;
  agent?: string;
  reason: string;
}

export type CommsKind = "ASSIGN" | "HANDOFF" | "BUG" | "REVIEW" | "FIX" | "STATUS" | "BORDER" | "CLEARANCE" | "RETURN" | "RECALL" | "EXPIRY";

export interface CommsEvent {
  id: string;
  ts: string;        // ISO 8601 timestamp
  from: string;      // agent id, "system", or a district id
  to: string;        // agent id, district id, or "all"
  kind: CommsKind;
  taskId: string | null;
  message: string;
}

export const DEFAULT_CONFIG: SupervisorConfig = {
  autoActivate: true,
  activeAgents: ["vance-01", "kora-02", "cipher-03", "torin-04", "nyx-05"],
  minQualityScore: 70,
};

// Simulation: ticks needed for one phase of work (develop, fix, or review).
export const WORK_TICKS = 2;

export function isReady(task: Task, tasks: Task[]): boolean {
  if (task.status !== "QUEUED") return false;
  return task.dependsOn.every((d) => {
    const dep = tasks.find((t) => t.id === d);
    return dep !== undefined && dep.status === "DONE";
  });
}

function busyAgents(tasks: Task[]): Set<string> {
  const busy = new Set<string>();
  for (const t of tasks) {
    if (t.status === "ASSIGNED" && t.developer) busy.add(t.developer);
    if (t.status === "IN_REVIEW" && t.reviewer) busy.add(t.reviewer);
    if (t.status === "ISSUE_OPEN" && t.fixer) busy.add(t.fixer);
  }
  return busy;
}

// One supervisory pass. Returns decisions; the caller applies them with applyDecision.
export function superviseOnce(tasks: Task[], cfg: SupervisorConfig = DEFAULT_CONFIG): Decision[] {
  const out: Decision[] = [];
  const active = new Set(cfg.activeAgents);

  // 1. Quality gate: Vance-01 reopens weak DONE work to Cipher-03.
  for (const t of tasks) {
    if (t.status === "DONE" && t.qualityScore !== null && t.qualityScore < cfg.minQualityScore) {
      out.push({ kind: "REOPEN", taskId: t.id, agent: PROBLEMER, reason: "quality " + t.qualityScore + " below " + cfg.minQualityScore });
    }
  }

  if (!cfg.autoActivate) {
    const ready = tasks.filter((t) => isReady(t, tasks));
    if (ready.length) out.push({ kind: "HOLD", reason: ready.length + " task(s) ready; autoActivate off" });
    return out;
  }

  const busy = busyAgents(tasks);
  const free = (a: string) => active.has(a) && !busy.has(a);

  // 2. Open issues go to Cipher-03 first.
  for (const t of tasks) {
    if (t.status === "ISSUE_OPEN" && !t.fixer && free(PROBLEMER)) {
      out.push({ kind: "ASSIGN_FIX", taskId: t.id, agent: PROBLEMER, reason: "open issue" });
      busy.add(PROBLEMER);
    }
  }

  // 3. Work awaiting inspection (new or re-fixed) goes to Kora-02.
  for (const t of tasks) {
    if ((t.status === "IN_REVIEW" || t.status === "FIXED") && !t.reviewer && free(VISITOR)) {
      out.push({ kind: "REVIEW", taskId: t.id, agent: VISITOR, reason: t.status === "FIXED" ? "fix ready for re-inspection" : "awaiting inspection" });
      busy.add(VISITOR);
    }
  }

  // 4. Ready tasks go to free developers.
  for (const t of tasks.filter((x) => isReady(x, tasks))) {
    const dev = DEVS.find((d) => free(d));
    if (!dev) break;
    out.push({ kind: "ASSIGN", taskId: t.id, agent: dev, reason: "ready and developer free" });
    busy.add(dev);
  }

  // 5. Report released agents with nothing to do so Vance-01 can allocate.
  const idle = Array.from(active).filter((a) => a !== LEAD && free(a) && !out.some((d) => d.agent === a));
  if (idle.length) out.push({ kind: "IDLE_REPORT", reason: "idle with no work: " + idle.join(", ") });
  return out;
}

// Apply one decision to a task list. Returns a new list; illegal transitions throw.
export function applyDecision(tasks: Task[], d: Decision): Task[] {
  return tasks.map((t) => {
    if (t.id !== d.taskId) return t;
    if (d.kind === "ASSIGN") {
      if (!canTransition(t.status, "ASSIGNED")) throw new Error("illegal " + t.status + " -> ASSIGNED");
      return { ...t, status: "ASSIGNED", developer: d.agent!, progress: 0 };
    }
    if (d.kind === "REVIEW") {
      // IN_REVIEW with no reviewer yet is the state after dev work completes: this only attaches the reviewer.
      const attach = t.status === "IN_REVIEW" && !t.reviewer;
      if (!attach && !canTransition(t.status, "IN_REVIEW")) throw new Error("illegal " + t.status + " -> IN_REVIEW");
      return { ...t, status: "IN_REVIEW", reviewer: d.agent!, progress: 0 };
    }
    if (d.kind === "ASSIGN_FIX") {
      if (t.status !== "ISSUE_OPEN") throw new Error("fix needs ISSUE_OPEN, got " + t.status);
      return { ...t, fixer: d.agent!, progress: 0 };
    }
    if (d.kind === "REOPEN") {
      if (!canTransition(t.status, "ISSUE_OPEN")) throw new Error("illegal " + t.status + " -> ISSUE_OPEN");
      return { ...t, status: "ISSUE_OPEN", fixer: null, reviewer: null, progress: 0 };
    }
    return t;
  });
}

// Turn decisions into comms log entries. Pure: the caller supplies the timestamp and the id prefix.
export function decisionsToComms(decisions: Decision[], ts: string, idPrefix: string): CommsEvent[] {
  const events: CommsEvent[] = [];
  decisions.forEach((d, i) => {
    const id = idPrefix + "-" + i;
    const name = (a?: string) => (a && AGENTS[a] ? AGENTS[a].name : "system");
    if (d.kind === "ASSIGN") {
      events.push({ id, ts, from: LEAD, to: d.agent!, kind: "ASSIGN", taskId: d.taskId!, message: "Task " + d.taskId + " assigned to " + name(d.agent) + " (" + d.reason + ")" });
    } else if (d.kind === "REVIEW") {
      events.push({ id, ts, from: LEAD, to: d.agent!, kind: "HANDOFF", taskId: d.taskId!, message: "Task " + d.taskId + " sent to " + name(d.agent) + " for review (" + d.reason + ")" });
    } else if (d.kind === "ASSIGN_FIX") {
      events.push({ id, ts, from: LEAD, to: d.agent!, kind: "BUG", taskId: d.taskId!, message: "Issue on " + d.taskId + " sent to " + name(d.agent) + " to fix" });
    } else if (d.kind === "REOPEN") {
      events.push({ id, ts, from: LEAD, to: d.agent!, kind: "BUG", taskId: d.taskId!, message: "Task " + d.taskId + " reopened: " + d.reason });
    } else {
      events.push({ id, ts, from: "system", to: "all", kind: "STATUS", taskId: null, message: d.reason });
    }
  });
  return events;
}

// Append-only comms log with a cap, so the feed stays bounded.
export function appendComms(log: CommsEvent[], events: CommsEvent[], cap = 200): CommsEvent[] {
  const next = log.concat(events);
  return next.length > cap ? next.slice(next.length - cap) : next;
}

// Filter for the terminal view. An empty agent means no filter.
export function filterComms(log: CommsEvent[], agent: string): CommsEvent[] {
  if (!agent) return log;
  return log.filter((e) => e.from === agent || e.to === agent);
}

// ---- WWW Exit Gate and Visa Protocol (WWW-Ausgangsschein) ----
// Controlled border gate. Double clearance: Governance (District 1) and Military (District 7).
//
// Visa state machine:
//   REQUESTED -> GOV_CLEARED -> GRANTED -> ACTIVE -> RETURNED
//   REQUESTED or GOV_CLEARED -> DENIED
//   ACTIVE -> RECALLED | EXPIRED
// The TTL countdown starts at the border crossing (ACTIVE).
//
// Clearance types:
//   API_BRIDGE: exit to a connected external node. An agent must always be stationed at the node.
//   WEB_RECON:  time-limited mission into the open web.
//
// TTL limits are defaults chosen for this build, not values from Felix. Change them in TTL_LIMITS.

export const GOVERNANCE_DISTRICT = "governance"; // District 1
export const MILITARY_DISTRICT = "military";     // District 7

export type ClearanceType = "API_BRIDGE" | "WEB_RECON";
export type VisaStatus = "REQUESTED" | "GOV_CLEARED" | "GRANTED" | "ACTIVE" | "RETURNED" | "RECALLED" | "EXPIRED" | "DENIED";

export const VISA_TRANSITIONS: Record<VisaStatus, VisaStatus[]> = {
  REQUESTED: ["GOV_CLEARED", "DENIED"],
  GOV_CLEARED: ["GRANTED", "DENIED"],
  GRANTED: ["ACTIVE"],
  ACTIVE: ["RETURNED", "RECALLED", "EXPIRED"],
  RETURNED: [],
  RECALLED: [],
  EXPIRED: [],
  DENIED: [],
};

export const TTL_LIMITS: Record<ClearanceType, { min: number; max: number }> = {
  API_BRIDGE: { min: 300, max: 3600 },
  WEB_RECON: { min: 300, max: 1800 },
};

export interface WwwVisa {
  id: string;
  agent: string;             // holder (agent id)
  type: ClearanceType;
  destination: string;       // node name for API_BRIDGE, target for WEB_RECON
  status: VisaStatus;
  ttlSeconds: number;
  requestedAt: string;
  govApprovedAt: string | null;
  militaryAuditAt: string | null;
  crossedAt: string | null;  // border crossing; TTL runs from here
  expiresAt: string | null;  // set at crossing
  returnedAt: string | null;
  nodeStation: string | null; // API_BRIDGE: agent stationed at the node
  reason: string | null;     // denial or recall reason
}

export interface WwwRequest {
  id: string;
  agent: string;
  type: ClearanceType;
  destination: string;
  ttlSeconds: number;
  nodeStation?: string | null;
}

export interface VisaResult {
  visas: WwwVisa[];
  events: CommsEvent[];
}

export interface ActiveSession {
  visaId: string;
  agent: string;
  destination: string;
  remainingSeconds: number;
}

export function canVisaTransition(from: VisaStatus, to: VisaStatus): boolean {
  return VISA_TRANSITIONS[from].indexOf(to) !== -1;
}

export function addSeconds(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString();
}

// Remaining TTL in whole seconds, floored at 0. Null when the visa has not crossed yet.
export function remainingSeconds(v: WwwVisa, nowIso: string): number | null {
  if (v.expiresAt === null) return null;
  const ms = Date.parse(v.expiresAt) - Date.parse(nowIso);
  return Math.max(0, Math.floor(ms / 1000));
}

function visaEvent(ts: string, from: string, to: string, kind: CommsKind, visaId: string, message: string): CommsEvent {
  return { id: visaId + "-" + kind + "-" + ts, ts, from, to, kind, taskId: null, message };
}

function agentName(id: string): string {
  return AGENTS[id] ? AGENTS[id].name : id;
}

function findVisa(visas: WwwVisa[], id: string): WwwVisa {
  const v = visas.find((x) => x.id === id);
  if (!v) throw new Error("unknown visa " + id);
  return v;
}

function updateVisa(visas: WwwVisa[], id: string, to: VisaStatus, patch: Partial<WwwVisa>): WwwVisa[] {
  const v = findVisa(visas, id);
  if (!canVisaTransition(v.status, to)) throw new Error("illegal visa " + v.status + " -> " + to);
  return visas.map((x) => (x.id === id ? { ...x, ...patch, status: to } : x));
}

// Step 1: an agent requests a visa. It starts in REQUESTED and Governance must clear it first.
export function requestClearance(visas: WwwVisa[], req: WwwRequest, ts: string): VisaResult {
  if (!AGENTS[req.agent]) throw new Error("unknown agent " + req.agent);
  if (visas.some((v) => v.id === req.id)) throw new Error("duplicate visa " + req.id);
  const open = visas.some((v) => v.agent === req.agent && (v.status === "REQUESTED" || v.status === "GOV_CLEARED" || v.status === "GRANTED" || v.status === "ACTIVE"));
  if (open) throw new Error(req.agent + " already has an open visa");
  const lim = TTL_LIMITS[req.type];
  if (!lim) throw new Error("unknown clearance type " + req.type);
  if (!req.destination) throw new Error("destination required");
  if (!Number.isInteger(req.ttlSeconds) || req.ttlSeconds < lim.min || req.ttlSeconds > lim.max) {
    throw new Error("ttl for " + req.type + " must be an integer from " + lim.min + " to " + lim.max + " seconds");
  }
  if (req.type === "API_BRIDGE") {
    if (!req.nodeStation) throw new Error("API_BRIDGE requires an agent stationed at the node");
    if (!AGENTS[req.nodeStation] || req.nodeStation === req.agent) throw new Error("station must be a different known agent");
  }
  const v: WwwVisa = {
    id: req.id, agent: req.agent, type: req.type, destination: req.destination, status: "REQUESTED",
    ttlSeconds: req.ttlSeconds, requestedAt: ts, govApprovedAt: null, militaryAuditAt: null,
    crossedAt: null, expiresAt: null, returnedAt: null, nodeStation: req.nodeStation ?? null, reason: null,
  };
  return {
    visas: visas.concat([v]),
    events: [visaEvent(ts, req.agent, GOVERNANCE_DISTRICT, "CLEARANCE", req.id, agentName(req.agent) + " requested visa " + req.id + ": " + req.type + " to " + req.destination + ", TTL " + req.ttlSeconds + "s")],
  };
}

// Step 2: Governance (District 1) clears the request.
export function governanceApprove(visas: WwwVisa[], id: string, ts: string): VisaResult {
  const next = updateVisa(visas, id, "GOV_CLEARED", { govApprovedAt: ts });
  const v = findVisa(next, id);
  return {
    visas: next,
    events: [visaEvent(ts, GOVERNANCE_DISTRICT, MILITARY_DISTRICT, "CLEARANCE", id, "Governance cleared visa " + id + " for " + agentName(v.agent) + "; sent to Military audit")],
  };
}

// Denial from REQUESTED or GOV_CLEARED. "by" is the district or agent that refused.
export function deny(visas: WwwVisa[], id: string, by: string, reason: string, ts: string): VisaResult {
  const next = updateVisa(visas, id, "DENIED", { reason });
  const v = findVisa(next, id);
  return {
    visas: next,
    events: [visaEvent(ts, by, v.agent, "CLEARANCE", id, "Visa " + id + " denied by " + agentName(by) + ": " + reason)],
  };
}

// Step 3: Military (District 7) audit. Approve grants the visa. Refusal denies it.
export function militaryAudit(visas: WwwVisa[], id: string, approve: boolean, ts: string, reason = "Military audit denied"): VisaResult {
  if (!approve) return deny(visas, id, MILITARY_DISTRICT, reason, ts);
  const next = updateVisa(visas, id, "GRANTED", { militaryAuditAt: ts });
  const v = findVisa(next, id);
  return {
    visas: next,
    events: [visaEvent(ts, MILITARY_DISTRICT, v.agent, "CLEARANCE", id, "Military audit passed: visa " + id + " GRANTED for " + agentName(v.agent))],
  };
}

// Step 4: the agent crosses the gate. The TTL countdown starts here.
export function crossBorder(visas: WwwVisa[], id: string, ts: string): VisaResult {
  const current = findVisa(visas, id);
  if (current.type === "API_BRIDGE" && !current.nodeStation) throw new Error("crossing refused: no agent stationed at node");
  const expiresAt = addSeconds(ts, current.ttlSeconds);
  const next = updateVisa(visas, id, "ACTIVE", { crossedAt: ts, expiresAt });
  return {
    visas: next,
    events: [visaEvent(ts, "system", current.agent, "BORDER", id, agentName(current.agent) + " crossed the gate to " + current.destination + ". TTL " + current.ttlSeconds + "s, expires " + expiresAt)],
  };
}

// Step 5a: the agent returns to base before the TTL ends.
export function returnToBase(visas: WwwVisa[], id: string, ts: string): VisaResult {
  const next = updateVisa(visas, id, "RETURNED", { returnedAt: ts });
  const v = findVisa(next, id);
  return {
    visas: next,
    events: [visaEvent(ts, v.agent, LEAD, "RETURN", id, agentName(v.agent) + " returned to base from " + v.destination)],
  };
}

// Step 5b: recall an active agent early, by Governance or Military.
export function recall(visas: WwwVisa[], id: string, by: string, reason: string, ts: string): VisaResult {
  const next = updateVisa(visas, id, "RECALLED", { reason, returnedAt: ts });
  const v = findVisa(next, id);
  return {
    visas: next,
    events: [visaEvent(ts, by, v.agent, "RECALL", id, "Recall of " + agentName(v.agent) + " from " + v.destination + ": " + reason)],
  };
}

// Timeout: every ACTIVE visa whose TTL has ended becomes EXPIRED. Visas still in TTL are untouched.
export function sweepVisas(visas: WwwVisa[], ts: string): VisaResult {
  const events: CommsEvent[] = [];
  const next = visas.map((v) => {
    if (v.status === "ACTIVE" && v.expiresAt !== null && Date.parse(v.expiresAt) <= Date.parse(ts)) {
      events.push(visaEvent(ts, "system", v.agent, "EXPIRY", v.id, "TTL ended for " + agentName(v.agent) + " at " + v.destination + "; visa " + v.id + " EXPIRED"));
      return { ...v, status: "EXPIRED" as VisaStatus };
    }
    return v;
  });
  return { visas: next, events };
}

// Active sessions outside the city, with remaining TTL.
export function activeSessions(visas: WwwVisa[], nowIso: string): ActiveSession[] {
  return visas
    .filter((v) => v.status === "ACTIVE")
    .map((v) => ({ visaId: v.id, agent: v.agent, destination: v.destination, remainingSeconds: remainingSeconds(v, nowIso) ?? 0 }));
}

// Gate status for the HUD. OPEN when a visa is GRANTED or ACTIVE, otherwise SECURED.
export function gateStatus(visas: WwwVisa[]): "SECURED" | "OPEN" {
  return visas.some((v) => v.status === "GRANTED" || v.status === "ACTIVE") ? "OPEN" : "SECURED";
}

// ---- Simulation: state, seed, and the tick that advances everything ----

export interface SimState {
  tick: number;
  tasks: Task[];
  visas: WwwVisa[];
  comms: CommsEvent[];
}

export function createSimState(tasks: Task[], visas: WwwVisa[], comms: CommsEvent[] = []): SimState {
  return { tick: 0, tasks, visas, comms };
}

// Deterministic quality for a review: base from the task id, raised by each completed fix cycle.
export function reviewScore(t: Task): number {
  let h = 0;
  for (let i = 0; i < t.id.length; i++) h = (h * 31 + t.id.charCodeAt(i)) % 1000;
  return 60 + (h % 20) + 15 * (t.fixes || 0);
}

// Work progression for one tick. Each active phase counts WORK_TICKS ticks, then moves forward.
function progressWork(tasks: Task[], nowIso: string, tickId: string, minQ: number): { tasks: Task[]; events: CommsEvent[] } {
  const events: CommsEvent[] = [];
  const next = tasks.map((t, idx) => {
    const ev = (kind: CommsKind, from: string, to: string, msg: string): void => {
      events.push({ id: tickId + "-w" + idx, ts: nowIso, from, to, kind, taskId: t.id, message: msg });
    };
    if (t.status === "ASSIGNED" && t.developer) {
      const p = (t.progress || 0) + 1;
      if (p < WORK_TICKS) return { ...t, progress: p };
      ev("STATUS", t.developer, LEAD, t.id + " complete, ready for review.");
      return { ...t, status: "IN_REVIEW" as TaskStatus, progress: 0, reviewer: null };
    }
    if (t.status === "ISSUE_OPEN" && t.fixer) {
      const p = (t.progress || 0) + 1;
      if (p < WORK_TICKS) return { ...t, progress: p };
      ev("FIX", t.fixer, VISITOR, "Fix pushed for " + t.id + ", requesting re-inspection.");
      return { ...t, status: "FIXED" as TaskStatus, progress: 0, fixes: (t.fixes || 0) + 1 };
    }
    if (t.status === "IN_REVIEW" && t.reviewer) {
      const p = (t.progress || 0) + 1;
      if (p < WORK_TICKS) return { ...t, progress: p };
      const score = reviewScore(t);
      if (score >= minQ) {
        ev("REVIEW", t.reviewer, LEAD, t.id + " approved, quality " + score + ".");
        return { ...t, status: "DONE" as TaskStatus, qualityScore: score, progress: 0 };
      }
      ev("BUG", t.reviewer, LEAD, t.id + " inspection found issues, quality " + score + ". Issue opened.");
      return { ...t, status: "ISSUE_OPEN" as TaskStatus, qualityScore: score, progress: 0, reviewer: null, fixer: null };
    }
    return t;
  });
  return { tasks: next, events };
}

// Advance the simulation by one step at time nowIso. Pure: returns a new state.
//   1. sweep visas whose TTL has ended
//   2. progress active work by one tick (completions and reviews)
//   3. run one supervisory pass and apply its decisions
//   4. log all comms. A repeated system idle report is not logged twice in a row.
export function simTick(s: SimState, nowIso: string, cfg: SupervisorConfig = DEFAULT_CONFIG, cap = 200): SimState {
  const tickId = "tick" + (s.tick + 1);
  const swept = sweepVisas(s.visas, nowIso);
  const worked = progressWork(s.tasks, nowIso, tickId, cfg.minQualityScore);
  let tasks = worked.tasks;
  const decisions = superviseOnce(tasks, cfg);
  for (const d of decisions) {
    if (d.kind === "HOLD" || d.kind === "IDLE_REPORT") continue;
    tasks = applyDecision(tasks, d);
  }
  let events = decisionsToComms(decisions, nowIso, tickId);
  const lastSystem = [...s.comms].reverse().find((e) => e.from === "system");
  events = events.filter((e) => !(e.from === "system" && lastSystem && lastSystem.message === e.message));
  return {
    tick: s.tick + 1,
    tasks,
    visas: swept.visas,
    comms: appendComms(s.comms, swept.events.concat(worked.events, events), cap),
  };
}

// Sample starting state for the HUD (same data the HUD showed before wiring). Times are relative to nowIso.
export function seedState(nowIso: string): SimState {
  const now = Date.parse(nowIso);
  const at = (minutesFromNow: number) => new Date(now + minutesFromNow * 60000).toISOString();
  const tasks: Task[] = [
    { id: "t1", title: "Schema and state", dependsOn: [], status: "DONE", developer: "torin-04", reviewer: "kora-02", fixer: null, qualityScore: 90, progress: 0, fixes: 0 },
    { id: "t2", title: "District rules", dependsOn: ["t1"], status: "IN_REVIEW", developer: "nyx-05", reviewer: "kora-02", fixer: null, qualityScore: null, progress: 0, fixes: 0 },
    { id: "t3", title: "Telemetry bridge", dependsOn: [], status: "ISSUE_OPEN", developer: "torin-04", reviewer: null, fixer: "cipher-03", qualityScore: null, progress: 0, fixes: 0 },
    { id: "t4", title: "Hierarchy tree", dependsOn: ["t2"], status: "QUEUED", developer: null, reviewer: null, fixer: null, qualityScore: null, progress: 0, fixes: 0 },
  ];
  const visas: WwwVisa[] = [
    { id: "v-nyx-01", agent: "nyx-05", type: "API_BRIDGE", destination: "Raspberry Pi node (station: Torin-04)", status: "ACTIVE", ttlSeconds: 1200,
      requestedAt: at(-6), govApprovedAt: at(-5), militaryAuditAt: at(-4), crossedAt: at(-3), expiresAt: at(17), returnedAt: null, nodeStation: "torin-04", reason: null },
    { id: "v-kora-02", agent: "kora-02", type: "WEB_RECON", destination: "open web: docs review", status: "REQUESTED", ttlSeconds: 600,
      requestedAt: at(-1), govApprovedAt: null, militaryAuditAt: null, crossedAt: null, expiresAt: null, returnedAt: null, nodeStation: null, reason: null },
  ];
  const seedComms: [string, string, CommsKind, string | null, string][] = [
    ["vance-01", "torin-04", "ASSIGN", "t1", "Task t1 assigned: schema and state."],
    ["torin-04", "vance-01", "STATUS", "t1", "t1 complete, ready for review."],
    ["kora-02", "vance-01", "REVIEW", "t1", "t1 approved, quality 90."],
    ["vance-01", "nyx-05", "ASSIGN", "t2", "Task t2 assigned: district rules."],
    ["kora-02", "torin-04", "BUG", "t3", "Telemetry bridge: null district id crash. Issue opened."],
    ["cipher-03", "kora-02", "FIX", "t3", "Fix pushed for t3, requesting re-inspection."],
    ["nyx-05", "governance", "CLEARANCE", null, "Visa v-nyx-01 requested: API bridge to Raspberry Pi node, station Torin-04."],
    ["governance", "military", "CLEARANCE", null, "Governance cleared v-nyx-01; sent to Military audit."],
    ["military", "nyx-05", "CLEARANCE", null, "Military audit passed: v-nyx-01 GRANTED."],
    ["nyx-05", "system", "BORDER", null, "Nyx-05 crossed the gate to the Raspberry Pi node. TTL started."],
  ];
  const comms: CommsEvent[] = seedComms.map((c, i) => ({
    id: "seed-" + i, ts: at(-(seedComms.length - i) * 5), from: c[0], to: c[1], kind: c[2], taskId: c[3], message: c[4],
  }));
  return createSimState(tasks, visas, comms);
}
