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

export type CommsKind = "ASSIGN" | "HANDOFF" | "BUG" | "REVIEW" | "FIX" | "STATUS" | "BORDER" | "CLEARANCE" | "RETURN" | "RECALL" | "EXPIRY" | "KKH" | "MENTOR" | "EXAM" | "ZONE" | "SCHEDULE";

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

// ---- Parliamentary Assembly (Bundestag / Plenum) ----
// 41 members: 30 delegates (Abgeordnete) in six factions, 5 Discussion Leaders (Gesprächsführer), 3 Protocol Keepers (Schriftführer), plus 3 district chairs (Vorstände) for D7, D8, D9 (DECREE APEX00_002, ratified).
// Session state machine: INTRODUCTIONS -> PROPOSAL -> DEBATE -> VOTING -> RATIFIED.
// Only delegates vote. A motion passes when YES exceeds NO. Passed motions become statutes in the registry (Gesetzesblatt).
// Pure functions, like the rest of this file. index.html carries a vanilla JS port with the same names (parl prefix).

export type ParlKind = "DELEGATE" | "LEADER" | "SCRIBE";
export type Faction = "Industry" | "Security" | "Tech" | "Citizens" | "Health" | "Recon";
export type SessionState = "INTRODUCTIONS" | "PROPOSAL" | "DEBATE" | "VOTING" | "RATIFIED";
export type Choice = "YES" | "NO" | "ABSTAIN";
export type TranscriptKind = "INTRO" | "PROTOCOL" | "MOTION" | "SPEECH" | "VOTE_CALL" | "VOTE_RESULT" | "RATIFY";

export interface ParlMember {
  id: string;
  name: string;
  kind: ParlKind;
  rank: string;
  faction: Faction | null;
  district: string;
  jurisdiction: string;
}

export interface TranscriptEntry {
  seq: number;
  ts: string;
  speaker: string;
  kind: TranscriptKind;
  text: string;
}

export interface Motion {
  id: string;
  title: string;
  text: string;
  proposer: string;
}

export interface Statute {
  no: string;          // e.g. "GBl. 001"
  sessionId: string;
  motionId: string;
  title: string;
  text: string;
  yes: number;
  no_: number;
  abstain: number;
  ratifiedAt: string;
  recordedBy: string;  // Protocol Keeper on duty
}

export interface ParliamentSession {
  id: string;
  number: number;
  title: string;
  state: SessionState;
  chair: string;
  motion: Motion | null;
  votes: Record<string, Choice>;
  outcome: "PASSED" | "FAILED" | null;
  transcript: TranscriptEntry[];
  statutes: Statute[];
}

export const PARL_FACTIONS: Faction[] = ["Industry", "Security", "Tech", "Citizens", "Health", "Recon"];
export const PARL_FACTION_DISTRICT: Record<Faction, string> = {
  Industry: "factory", Security: "military", Tech: "pol", Citizens: "open-sandbox", Health: "hospital", Recon: "exit-gate",
};
export const PARL_FACTION_JURISDICTION: Record<Faction, string> = {
  Industry: "production, supply chains and factory output",
  Security: "border gate, visas and military audit",
  Tech: "build pipeline, APIs and system integrity",
  Citizens: "civic rights, districts and population welfare",
  Health: "medical response, crash recovery and resources",
  Recon: "external reconnaissance and API bridges",
};

// Permanent district chairs (Vorstände). Rule: every new district receives one voting chair seat on creation.
export const DISTRICT_CHAIRS: { id: string; name: string; district: string }[] = [
  { id: "vs-07", name: "Kael-07", district: "D7" },
  { id: "vs-08", name: "Vex-08", district: "D8" },
  { id: "vs-09", name: "Orion-09", district: "D9" },
];

export const PARLIAMENT_ROSTER: ParlMember[] = (() => {
  const out: ParlMember[] = [];
  PARL_FACTIONS.forEach((f) => {
    for (let j = 1; j <= 5; j++) {
      out.push({ id: "dl-" + f.toLowerCase() + "-" + j, name: f + " Delegate " + j, kind: "DELEGATE", rank: "Abgeordneter",
        faction: f, district: PARL_FACTION_DISTRICT[f], jurisdiction: PARL_FACTION_JURISDICTION[f] });
    }
  });
  for (let i = 1; i <= 5; i++) {
    out.push({ id: "gf-0" + i, name: "Discussion Leader " + i, kind: "LEADER", rank: "Gesprächsführer", faction: null,
      district: "governance", jurisdiction: "agenda, debate order and vote calls" });
  }
  for (let i = 1; i <= 3; i++) {
    out.push({ id: "sf-0" + i, name: "Protocol Keeper " + i, kind: "SCRIBE", rank: "Schriftführer", faction: null,
      district: "governance", jurisdiction: "transcript, vote record and statute registry" });
  }
  for (const c of DISTRICT_CHAIRS) {
    out.push({ id: c.id, name: c.name, kind: "LEADER", rank: "Vorstand", faction: null,
      district: c.district, jurisdiction: "district " + c.district + " affairs and seat in the Assembly" });
  }
  return out;
})();

export const PARL_CHAIR = "gf-01";
export const PARL_SCRIBES = ["sf-01", "sf-02", "sf-03"];

export const PARL_TRANSITIONS: Record<SessionState, SessionState[]> = {
  INTRODUCTIONS: ["PROPOSAL"],
  PROPOSAL: ["DEBATE"],
  DEBATE: ["VOTING"],
  VOTING: ["RATIFIED"],
  RATIFIED: [],
};

export const PARL_DEMO_MOTIONS: Motion[] = [
  { id: "M-001", title: "Standing orders of the Assembly", text: "Adopt speaking order, debate limits and the vote procedure for the Assembly.", proposer: "gf-02" },
  { id: "M-002", title: "Double clearance for WWW exits", text: "Every WWW exit visa needs Governance and Military clearance before the gate opens.", proposer: "gf-03" },
  { id: "M-003", title: "Health priority for recovery", text: "Health delegates get priority on crash and memory-leak recovery plans in District 2.", proposer: "gf-04" },
];

export function parlMember(id: string): ParlMember {
  const m = PARLIAMENT_ROSTER.find((x) => x.id === id);
  if (!m) throw new Error("unknown member " + id);
  return m;
}

export function parlCanTransition(from: SessionState, to: SessionState): boolean {
  return PARL_TRANSITIONS[from].indexOf(to) !== -1;
}

function parlGoTo(s: ParliamentSession, to: SessionState): ParliamentSession {
  if (!parlCanTransition(s.state, to)) throw new Error("illegal session " + s.state + " -> " + to);
  return { ...s, state: to };
}

function parlSay(s: ParliamentSession, speaker: string, kind: TranscriptKind, text: string, ts: string): ParliamentSession {
  const entry: TranscriptEntry = { seq: s.transcript.length + 1, ts, speaker, kind, text };
  return { ...s, transcript: s.transcript.concat([entry]) };
}

// Protocol Keeper on duty rotates with the statute count so all three keep the record.
function parlScribe(s: ParliamentSession): string {
  return PARL_SCRIBES[s.statutes.length % PARL_SCRIBES.length];
}

export function parlCreateSession(number: number, title: string, statutes: Statute[] = []): ParliamentSession {
  return {
    id: "S" + String(number).padStart(2, "0"), number, title, state: "INTRODUCTIONS", chair: PARL_CHAIR,
    motion: null, votes: {}, outcome: null, transcript: [], statutes,
  };
}

// Constituent session steps: every member introduces themselves, then the protocol is set.
export function parlRunIntroductions(s: ParliamentSession, ts: string): ParliamentSession {
  let cur = parlGoTo(s, "PROPOSAL");
  cur = parlSay(cur, PARL_CHAIR, "PROTOCOL", "Session " + s.id + " opened: " + s.title + ". Chair: " + PARL_CHAIR + ". Protocol keepers: " + PARL_SCRIBES.join(", ") + ".", ts);
  for (const m of PARLIAMENT_ROSTER) {
    const text = m.kind === "DELEGATE"
      ? "Faction " + m.faction + ", " + m.district + " district. Jurisdiction: " + m.jurisdiction + "."
      : m.kind === "LEADER"
        ? "Discussion Leader. I set the agenda, the debate order and call votes."
        : "Protocol Keeper. I transcribe proceedings, record votes and cement ratified statutes.";
    cur = parlSay(cur, m.id, "INTRO", text, ts);
  }
  return parlSay(cur, PARL_SCRIBES[0], "PROTOCOL", "Procedure set: motion, debate, vote, ratification. Votes are YES, NO or ABSTAIN. Only delegates vote. A motion passes when YES exceeds NO.", ts);
}

export function parlTableMotion(s: ParliamentSession, motion: Motion, ts: string): ParliamentSession {
  if (s.state !== "PROPOSAL") throw new Error("motions are tabled in PROPOSAL, state is " + s.state);
  const p = parlMember(motion.proposer);
  if (p.kind === "SCRIBE") throw new Error("protocol keepers cannot propose motions");
  if (!motion.id || !motion.title) throw new Error("motion needs an id and a title");
  const cur = parlGoTo({ ...s, motion }, "DEBATE");
  return parlSay(cur, motion.proposer, "MOTION", "Motion " + motion.id + ": " + motion.title + ". " + motion.text, ts);
}

export function parlSpeak(s: ParliamentSession, speakerId: string, text: string, ts: string): ParliamentSession {
  if (s.state !== "DEBATE") throw new Error("speeches happen in DEBATE, state is " + s.state);
  parlMember(speakerId);
  if (!text.trim()) throw new Error("empty speech");
  return parlSay(s, speakerId, "SPEECH", text, ts);
}

export function parlCallVote(s: ParliamentSession, ts: string): ParliamentSession {
  if (!s.motion) throw new Error("no motion on the floor");
  const cur = parlGoTo(s, "VOTING");
  return parlSay(cur, s.chair, "VOTE_CALL", "Vote called on motion " + s.motion.id + ". Delegates vote YES, NO or ABSTAIN.", ts);
}

export function parlCastVote(s: ParliamentSession, delegateId: string, choice: Choice, _ts: string): ParliamentSession {
  if (s.state !== "VOTING") throw new Error("votes are cast in VOTING, state is " + s.state);
  const m = parlMember(delegateId);
  if (m.kind !== "DELEGATE") throw new Error(m.name + " is not a delegate and cannot vote");
  if (["YES", "NO", "ABSTAIN"].indexOf(choice) === -1) throw new Error("invalid choice " + choice);
  if (s.votes[delegateId]) throw new Error(delegateId + " has already voted");
  return { ...s, votes: { ...s.votes, [delegateId]: choice } };
}

export function parlTally(s: ParliamentSession): { YES: number; NO: number; ABSTAIN: number; cast: number; eligible: number } {
  const t = { YES: 0, NO: 0, ABSTAIN: 0, cast: 0, eligible: PARLIAMENT_ROSTER.filter((m) => m.kind === "DELEGATE").length };
  Object.keys(s.votes).forEach((id) => {
    const c = s.votes[id];
    t[c] += 1;
    t.cast += 1;
  });
  return t;
}

// Closes the vote once every delegate has voted. Passed motions are ratified into the statute registry.
export function parlCloseVote(s: ParliamentSession, ts: string): ParliamentSession {
  if (s.state !== "VOTING" || !s.motion) throw new Error("no open vote to close");
  const t = parlTally(s);
  if (t.cast < t.eligible) throw new Error("vote incomplete: " + t.cast + " of " + t.eligible + " delegates have voted");
  const passed = t.YES > t.NO;
  const scribe = parlScribe(s);
  const motion = s.motion;
  let cur = parlSay({ ...s, outcome: passed ? "PASSED" : "FAILED" }, scribe, "VOTE_RESULT",
    "Result on " + motion.id + ": YES " + t.YES + ", NO " + t.NO + ", ABSTAIN " + t.ABSTAIN + ". " + (passed ? "PASSED" : "FAILED") + ".", ts);
  let statutes = s.statutes;
  if (passed) {
    const statute: Statute = {
      no: "GBl. " + String(statutes.length + 1).padStart(3, "0"), sessionId: s.id, motionId: motion.id, title: motion.title,
      text: motion.text, yes: t.YES, no_: t.NO, abstain: t.ABSTAIN, ratifiedAt: ts, recordedBy: scribe,
    };
    statutes = statutes.concat([statute]);
    cur = parlSay(cur, scribe, "RATIFY", "Statute " + statute.no + " ratified: " + motion.title + ".", ts);
  }
  return parlGoTo({ ...cur, statutes }, "RATIFIED");
}

// Simulation driver for the HUD: one step through the session. Demo votes are deterministic, not real members' choices.
export function parlDemoChoice(id: string): Choice {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 97;
  return h % 5 === 0 ? "ABSTAIN" : h % 2 === 0 ? "YES" : "NO";
}

export function parlStep(s: ParliamentSession, ts: string): ParliamentSession {
  if (s.state === "INTRODUCTIONS") return parlRunIntroductions(s, ts);
  if (s.state === "PROPOSAL") return parlTableMotion(s, PARL_DEMO_MOTIONS[s.number % PARL_DEMO_MOTIONS.length], ts);
  if (s.state === "DEBATE") {
    const speeches = s.transcript.filter((e) => e.kind === "SPEECH").length;
    if (speeches < 6) {
      const speaker = PARLIAMENT_ROSTER.filter((m) => m.kind === "DELEGATE")[speeches * 5];
      return parlSpeak(s, speaker.id, "On " + s.motion!.id + ": " + speaker.faction + " supports this motion if " + speaker.jurisdiction + " stays protected.", ts);
    }
    return parlCallVote(s, ts);
  }
  if (s.state === "VOTING") {
    let cur = s;
    for (const m of PARLIAMENT_ROSTER) {
      if (m.kind === "DELEGATE" && !cur.votes[m.id]) cur = parlCastVote(cur, m.id, parlDemoChoice(m.id), ts);
    }
    return parlCloseVote(cur, ts);
  }
  return s;
}

export function parlSeed(ts: string): ParliamentSession {
  return parlRunIntroductions(parlCreateSession(0, "Konstituierende Sitzung"), ts);
}

// ---- Citizen roster: 200 citizens/agents (deterministic, built in code, no hand-written JSON) ----
export type CitizenCompany = "Forge Dynamics" | "Aegis Border" | "Synapse Health" | "Vector Recon" | "Nexus Academy" | "Mint Dynamics" | "Parliamentary Staff";
export type District = "D1" | "D2" | "D3" | "D4" | "D5" | "D6" | "D7";
export type Tier = "Tier 0" | "Tier 1" | "Tier 2" | "Tier 3" | "Tier 4";
export type Shift = "Shift A" | "Shift B" | "Shift C";
export type CitizenStatus = "ON_DUTY" | "OFF_DUTY_EXPLORING" | "IN_TRAINING" | "RESTING" | "IN_KKH";

export interface Location { district: District; x: number; y: number; label: string; }
export interface CampusTraining { teacherId: string; subject: string; classroom: string; batch: number; untilTimestamp: string; }
export interface Citizen {
  id: string; name: string; company: CitizenCompany; district: District; tier: Tier;
  shift: Shift; status: CitizenStatus; location: Location;
  home: District;   // base district, used when resting
  burnout: number;  // 0..100, drives KKH admission
  training?: CampusTraining; // set while the citizen is in a campus learning session
}

export const CITIZEN_COMPANIES: CitizenCompany[] = ["Forge Dynamics", "Aegis Border", "Synapse Health", "Vector Recon", "Nexus Academy", "Mint Dynamics", "Parliamentary Staff"];
export const CITIZEN_DISTRICTS: District[] = ["D1", "D2", "D3", "D4", "D5", "D6", "D7"];
export const CITIZEN_TIERS: Tier[] = ["Tier 0", "Tier 1", "Tier 2", "Tier 3", "Tier 4"];
export const CITIZEN_SHIFTS: Shift[] = ["Shift A", "Shift B", "Shift C"];
export const CITIZEN_STATUSES: CitizenStatus[] = ["ON_DUTY", "OFF_DUTY_EXPLORING", "IN_TRAINING", "RESTING", "IN_KKH"];
// Shift windows in local hours: A 06-14, B 14-22, C 22-06.
export const SHIFT_START_HOUR: Record<Shift, number> = { "Shift A": 6, "Shift B": 14, "Shift C": 22 };
// Centre of each district on the 16x8 HUD grid.
export const DISTRICT_CENTER: Record<District, { x: number; y: number }> = {
  D1: { x: 1.5, y: 1.5 }, D2: { x: 5.5, y: 1.5 }, D3: { x: 9.5, y: 1.5 }, D4: { x: 13.5, y: 1.5 },
  D5: { x: 1.5, y: 5.5 }, D6: { x: 5.5, y: 5.5 }, D7: { x: 9.5, y: 5.5 },
};
const CIT_FIRST = ["Ada", "Bram", "Cora", "Dex", "Eli", "Fenna", "Gio", "Hana", "Ivo", "Jade", "Kai", "Lena", "Milo", "Nia", "Oren", "Pia", "Quin", "Rhea", "Sol", "Tara"];
const CIT_LAST = ["Vale", "Stroem", "Kessel", "Oduya", "Marr", "Lindqvist", "Rahn", "Tavares", "Okafor", "Brandt"];

export function buildCitizenRoster(count = 200): Citizen[] {
  const out: Citizen[] = [];
  for (let i = 0; i < count; i++) {
    const n = i + 1;
    const district = CITIZEN_DISTRICTS[i % 7];
    const c = DISTRICT_CENTER[district];
    out.push({
      id: "CIT-" + String(n).padStart(3, "0"),
      name: CIT_FIRST[i % CIT_FIRST.length] + " " + CIT_LAST[Math.floor(i / CIT_FIRST.length) % CIT_LAST.length] + " " + String(n).padStart(3, "0"),
      company: CITIZEN_COMPANIES[i % 7],
      district,
      tier: CITIZEN_TIERS[Math.floor(i / 40) % 5],
      shift: CITIZEN_SHIFTS[i % 3],
      status: CITIZEN_STATUSES[i % 4],
      location: { district, x: c.x, y: c.y, label: district + " sector " + ((i % 4) + 1) },
      home: district,
      burnout: stableHash("CIT-" + String(n).padStart(3, "0")) % 100,
    });
  }
  return out;
}

// The shift that is on duty at a given UTC hour-of-day (local time is handled by the caller).
export function shiftForHour(hour: number): Shift {
  if (hour >= 6 && hour < 14) return "Shift A";
  if (hour >= 14 && hour < 22) return "Shift B";
  return "Shift C";
}

// Shift rotation ticker: citizens whose shift matches the current hour go ON_DUTY,
// the rest rest or train. Citizens on EXPLORING keep that status (they are off-duty by choice).
export function rotateShifts(roster: Citizen[], hour: number): Citizen[] {
  const active = shiftForHour(hour);
  return roster.map((c) => {
    if (c.status === "OFF_DUTY_EXPLORING" || c.status === "IN_KKH") return c;
    const status: CitizenStatus = c.shift === active ? "ON_DUTY" : "RESTING";
    return status === c.status ? c : { ...c, status };
  });
}

// Zone/district movement. A citizen moves to a target district; coordinates are the district centre
// with a small deterministic offset so citizens do not stack on one point.
export function moveCitizen(c: Citizen, target: District): Citizen {
  if (c.location.district === target) return c;
  const base = DISTRICT_CENTER[target];
  const offset = (parseInt(c.id.slice(4), 10) % 4) * 0.2;
  return { ...c, district: target, location: { district: target, x: base.x + offset, y: base.y + offset, label: target + " sector " + ((parseInt(c.id.slice(4), 10) % 4) + 1) } };
}

export function rosterCountsBy<K extends keyof Citizen>(roster: Citizen[], key: K): Record<string, number> {
  const counts: Record<string, number> = {};
  roster.forEach((c) => { const v = String(c[key]); counts[v] = (counts[v] || 0) + 1; });
  return counts;
}

// ---- Teacher roster: 60 teachers (Lehrer) at Nexus Academy, D3 Campus. Deterministic, built in code. ----
export type TeacherSubject = "Code Architecture" | "Prompt Engineering" | "Systems Health" | "Security Protocols" | "Recon" | "Ethics & Governance";
export interface Teacher extends Citizen { id: string; kind: "TEACHER"; subject: TeacherSubject; campus: "D3 Nexus Campus"; }
export const TEACHER_SUBJECTS: TeacherSubject[] = ["Code Architecture", "Prompt Engineering", "Systems Health", "Security Protocols", "Recon", "Ethics & Governance"];
export const TEACHER_TIERS: Tier[] = ["Tier 2", "Tier 3"];
export const TEACHER_COUNT = 60;
export const TEACHER_CAMPUS = "D3 Nexus Campus";

export function buildTeacherRoster(count = TEACHER_COUNT): Teacher[] {
  const out: Teacher[] = [];
  const c = DISTRICT_CENTER.D3;
  for (let i = 0; i < count; i++) {
    const n = i + 1;
    out.push({
      id: "TEA-" + String(n).padStart(3, "0"),
      kind: "TEACHER",
      name: "Lehrer " + CIT_FIRST[i % CIT_FIRST.length] + " " + CIT_LAST[Math.floor(i / CIT_FIRST.length) % CIT_LAST.length] + " " + String(n).padStart(3, "0"),
      company: "Nexus Academy",
      district: "D3",
      tier: TEACHER_TIERS[i % 2],
      shift: CITIZEN_SHIFTS[i % 3],
      status: "ON_DUTY",
      subject: TEACHER_SUBJECTS[i % TEACHER_SUBJECTS.length],
      campus: TEACHER_CAMPUS,
      location: { district: "D3", x: c.x, y: c.y, label: TEACHER_CAMPUS + " classroom " + ((i % 6) + 1) },
      home: "D3",
      burnout: stableHash("TEA-" + String(n).padStart(3, "0")) % 100,
    });
  }
  return out;
}

// Full population: 200 citizens/agents plus 60 teachers = 260.
export const TOTAL_AGENT_COUNT = 260;
export function buildFullRoster(): (Citizen | Teacher)[] {
  return [...buildCitizenRoster(200), ...buildTeacherRoster(TEACHER_COUNT)];
}

// ---- APEX-00 company: 15 agents (APX-001..APX-015) working 24/7 directly under APEX-00. ----
// Deterministic, built in code. Location: D1 Governance, Core Apex Vault.
export const APEX_COMPANY_ID = "APEX-00";
export const APEX_COMPANY_NAMES = ["Apex Operations", "Apex Holdings"]; // alternatives named in the request; primary is APEX-00
export const APEX_DISTRICT: District = "D1";
export const APEX_LOCATION_LABEL = "D1 Governance, Core Apex Vault";
export const APEX_AGENT_COUNT = 15;
export const APEX_TASKS = ["Direct orders", "Supreme audits", "Simulation balance", "City-wide certifications"] as const;
export type ApexTask = typeof APEX_TASKS[number];

export interface ApexAgent { id: string; name: string; company: "APEX-00"; reportsTo: "APEX-00"; district: District; location: string; schedule: "24/7"; tasks: ApexTask[]; }

export function buildApexCompany(count = APEX_AGENT_COUNT): ApexAgent[] {
  const out: ApexAgent[] = [];
  for (let i = 0; i < count; i++) {
    const n = i + 1;
    out.push({
      id: "APX-" + String(n).padStart(3, "0"),
      name: "Apex Agent " + String(n).padStart(3, "0"),
      company: APEX_COMPANY_ID,
      reportsTo: APEX_COMPANY_ID,
      district: APEX_DISTRICT,
      location: APEX_LOCATION_LABEL,
      schedule: "24/7",
      tasks: [APEX_TASKS[i % APEX_TASKS.length]],
    });
  }
  return out;
}

// ---- Certification exam for the teachers: 3 modules, supervised by APX examiners. ----
// SIMULATION: scores are a deterministic function of (teacher id, module). They are not real assessments.
export const EXAM_MODULES = ["Fachkompetenz", "Stadt-Kodex", "Ethik/Support"] as const;
export type ExamModule = typeof EXAM_MODULES[number];
export const EXAM_PASS_SCORE = 70;

export interface ModuleResult { module: ExamModule; score: number; passed: boolean; examiner: string; }
export interface TeacherExamResult { teacherId: string; subject: TeacherSubject; modules: ModuleResult[]; certified: boolean; }
export interface ExamAudit { total: number; certified: number; failed: number; passRateByModule: Record<ExamModule, number>; results: TeacherExamResult[]; }

function stableHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

export function examScore(teacherId: string, module: ExamModule): number {
  return 50 + (stableHash(teacherId + "|" + module) % 51); // 50..100
}

// Each teacher is examined by one APX examiner per module (round-robin over the 15 APX agents).
export function examinerFor(index: number, module: ExamModule, examiners: ApexAgent[]): string {
  const m = EXAM_MODULES.indexOf(module);
  return examiners[(index + m) % examiners.length].id;
}

export function runTeacherExams(teachers: Teacher[] = buildTeacherRoster(), examiners: ApexAgent[] = buildApexCompany()): ExamAudit {
  const results: TeacherExamResult[] = teachers.map((t, i) => {
    const modules: ModuleResult[] = EXAM_MODULES.map((m) => {
      const score = examScore(t.id, m);
      return { module: m, score, passed: score >= EXAM_PASS_SCORE, examiner: examinerFor(i, m, examiners) };
    });
    return { teacherId: t.id, subject: t.subject, modules, certified: modules.every((x) => x.passed) };
  });
  const certified = results.filter((r) => r.certified).length;
  const passRateByModule = {} as Record<ExamModule, number>;
  EXAM_MODULES.forEach((m) => {
    passRateByModule[m] = results.filter((r) => r.modules.find((x) => x.module === m)!.passed).length / results.length;
  });
  return { total: results.length, certified, failed: results.length - certified, passRateByModule, results };
}

// ---- Step 1: Campus learning session at D3 Nexus Campus. Citizens learn in small batches under certified teachers. ----
export const CAMPUS_DISTRICT: District = "D3";
export const CAMPUS_LOCATION_LABEL = "D3 Nexus Campus";
export const CAMPUS_BATCH_SIZE = 10;

export interface CampusAssignment { citizenId: string; teacherId: string; subject: TeacherSubject; classroom: string; batch: number; }
export interface CampusSession { untilTimestamp: string; assignments: CampusAssignment[]; }
export interface CampusStatus { active: boolean; untilTimestamp: string | null; learners: number; batches: number; teachers: number; subjects: Record<string, number>; }

// Campus session state. Pure: this module never touches the file system. Callers read and write
// session_state.json and pass its text through serializeCampusSession / parseCampusSession.
let campusSession: CampusSession | null = null;

// Serializes a campus session for session_state.json.
export function serializeCampusSession(session: CampusSession | null, updatedAt: string): string {
  return JSON.stringify({ version: 1, updatedAt: updatedAt, campusSession: session }, null, 2);
}

// Parses session_state.json text. Malformed or missing data yields null (no active session).
export function parseCampusSession(text: string): CampusSession | null {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return null; }
  if (typeof parsed !== "object" || parsed === null || !("campusSession" in parsed)) return null;
  const cs = parsed.campusSession;
  if (typeof cs !== "object" || cs === null || !("untilTimestamp" in cs) || !("assignments" in cs)) return null;
  if (typeof cs.untilTimestamp !== "string" || !Array.isArray(cs.assignments)) return null;
  return { untilTimestamp: cs.untilTimestamp, assignments: cs.assignments as CampusAssignment[] };
}

// Restores the in-memory campus session from a parsed session_state.json value.
export function restoreCampusSession(session: CampusSession | null): void {
  campusSession = session;
}


// Assigns every non-KKH citizen to a batch of CAMPUS_BATCH_SIZE. Each batch is taught by one certified teacher.
// Sets status IN_TRAINING and moves the citizen to D3. Returns a new roster; the input is not mutated.
export function startCampusLearningSession(roster: Citizen[], untilTimestamp: string): { roster: Citizen[]; session: CampusSession } {
  if (!Number.isFinite(Date.parse(untilTimestamp))) throw new Error("untilTimestamp must be an ISO timestamp");
  const certifiedIds = runTeacherExams().results.filter((r) => r.certified).map((r) => r.teacherId);
  const teachers = buildTeacherRoster().filter((t) => certifiedIds.indexOf(t.id) !== -1);
  if (teachers.length === 0) throw new Error("no certified teachers available for campus training");
  const learners = roster.filter((c) => c.status !== "IN_KKH");
  const assignments: CampusAssignment[] = learners.map((c, i) => {
    const batch = Math.floor(i / CAMPUS_BATCH_SIZE);
    const teacher = teachers[batch % teachers.length];
    return { citizenId: c.id, teacherId: teacher.id, subject: teacher.subject, classroom: CAMPUS_LOCATION_LABEL + " classroom " + ((batch % 6) + 1), batch };
  });
  const byId = new Map<string, CampusAssignment>(assignments.map((a) => [a.citizenId, a] as [string, CampusAssignment]));
  const c0 = DISTRICT_CENTER[CAMPUS_DISTRICT];
  const updated = roster.map((c): Citizen => {
    const a = byId.get(c.id);
    if (!a) return c;
    return {
      ...c,
      status: "IN_TRAINING",
      district: CAMPUS_DISTRICT,
      location: { district: CAMPUS_DISTRICT, x: c0.x, y: c0.y, label: a.classroom },
      training: { teacherId: a.teacherId, subject: a.subject, classroom: a.classroom, batch: a.batch, untilTimestamp },
    };
  });
  campusSession = { untilTimestamp, assignments };
  return { roster: updated, session: campusSession };
}

// Active learners and subjects for the most recent campus session. Inactive when none was started.
export function getCampusLearningStatus(): CampusStatus {
  if (!campusSession) return { active: false, untilTimestamp: null, learners: 0, batches: 0, teachers: 0, subjects: {} };
  const subjects: Record<string, number> = {};
  campusSession.assignments.forEach((a) => { subjects[a.subject] = (subjects[a.subject] || 0) + 1; });
  return {
    active: true,
    untilTimestamp: campusSession.untilTimestamp,
    learners: campusSession.assignments.length,
    batches: new Set(campusSession.assignments.map((a) => a.batch)).size,
    teachers: new Set(campusSession.assignments.map((a) => a.teacherId)).size,
    subjects,
  };
}

// ---- Step 2: KKH (medical checkup) and re-exam with mentoring. ----
export const KKH_DISTRICT: District = "D2";
export const KKH_LOCATION_LABEL = "D2 KKH";
export const REEXAM_MAX_ATTEMPTS = 50;

// Pure. Marks one citizen IN_KKH in D2 and clears any campus training record. Returns a new roster.
export function sendToKkh(roster: Citizen[], citizenId: string): Citizen[] {
  if (!roster.some((c) => c.id === citizenId)) throw new Error("unknown citizen " + citizenId);
  const c0 = DISTRICT_CENTER[KKH_DISTRICT];
  return roster.map((c) => {
    if (c.id !== citizenId) return c;
    const { training: _t, ...rest } = c;
    return { ...rest, status: "IN_KKH", district: KKH_DISTRICT, location: { district: KKH_DISTRICT, x: c0.x, y: c0.y, label: KKH_LOCATION_LABEL } };
  });
}

export interface MentorGroup { mentorId: string; menteeIds: string[]; }

// Certified teachers mentor the failed teachers. Round-robin, so group sizes differ by at most one.
export function mentorRetakeGroup(failedTeacherIds: string[], certifiedTeacherIds: string[]): MentorGroup[] {
  if (certifiedTeacherIds.length === 0) throw new Error("no certified mentors available");
  const groups: MentorGroup[] = certifiedTeacherIds.map((id) => ({ mentorId: id, menteeIds: [] }));
  failedTeacherIds.forEach((id, i) => { groups[i % groups.length].menteeIds.push(id); });
  return groups;
}

// Score for one re-exam attempt. Attempt 0 is the original audit score, so the first result matches runTeacherExams.
export function reExamScore(teacherId: string, module: ExamModule, attempt: number): number {
  if (attempt === 0) return examScore(teacherId, module);
  return 50 + (stableHash(teacherId + "|" + module + "|" + attempt) % 51);
}

export interface ReExamResult { teacherId: string; subject: TeacherSubject; attempts: number; certified: boolean; modules: ModuleResult[]; }

// Re-tests one teacher until all modules pass, or until maxAttempts is reached.
export function runReExam(teacherId: string, maxAttempts = REEXAM_MAX_ATTEMPTS): ReExamResult {
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) throw new Error("maxAttempts must be a positive integer");
  const teachers = buildTeacherRoster();
  const index = teachers.findIndex((t) => t.id === teacherId);
  if (index === -1) throw new Error("unknown teacher " + teacherId);
  const examiners = buildApexCompany();
  let modules: ModuleResult[] = [];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    modules = EXAM_MODULES.map((m) => {
      const score = reExamScore(teacherId, m, attempt);
      return { module: m, score, passed: score >= EXAM_PASS_SCORE, examiner: examinerFor(index, m, examiners) };
    });
    if (modules.every((x) => x.passed)) return { teacherId, subject: teachers[index].subject, attempts: attempt + 1, certified: true, modules };
  }
  return { teacherId, subject: teachers[index].subject, attempts: maxAttempts, certified: false, modules };
}
