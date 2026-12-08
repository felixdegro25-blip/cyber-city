// Squad 01 / Team Alpha supervisor: decision engine, task delegation, and comms logging.
// Pure functions. The caller applies decisions and appends comms events. No I/O, no agent activation here.
//
// Agents (Felix, confirmed):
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

export type CommsKind = "ASSIGN" | "HANDOFF" | "BUG" | "REVIEW" | "FIX" | "STATUS";

export interface CommsEvent {
  id: string;
  ts: string;        // ISO 8601 timestamp
  from: string;      // agent id, or "system"
  to: string;        // agent id, or "all"
  kind: CommsKind;
  taskId: string | null;
  message: string;
}

export const DEFAULT_CONFIG: SupervisorConfig = {
  autoActivate: true,
  activeAgents: ["vance-01", "kora-02", "cipher-03", "torin-04", "nyx-05"],
  minQualityScore: 70,
};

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
    if (t.status === "ISSUE_OPEN" && free(PROBLEMER)) {
      out.push({ kind: "ASSIGN_FIX", taskId: t.id, agent: PROBLEMER, reason: "open issue" });
      busy.add(PROBLEMER);
    }
  }

  // 3. Work awaiting inspection (new or re-fixed) goes to Kora-02.
  for (const t of tasks) {
    if ((t.status === "IN_REVIEW" || t.status === "FIXED") && free(VISITOR)) {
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
      return { ...t, status: "ASSIGNED", developer: d.agent! };
    }
    if (d.kind === "REVIEW") {
      if (!canTransition(t.status, "IN_REVIEW")) throw new Error("illegal " + t.status + " -> IN_REVIEW");
      return { ...t, status: "IN_REVIEW", reviewer: d.agent! };
    }
    if (d.kind === "ASSIGN_FIX") {
      if (!canTransition(t.status, "FIXED")) throw new Error("illegal " + t.status + " -> FIXED");
      return { ...t, fixer: d.agent! };
    }
    if (d.kind === "REOPEN") {
      if (!canTransition(t.status, "ISSUE_OPEN")) throw new Error("illegal " + t.status + " -> ISSUE_OPEN");
      return { ...t, status: "ISSUE_OPEN", fixer: null, reviewer: null };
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
