// Squad 01 / Team Alpha supervisor: decision engine and task delegation logic.
// Pure functions. The caller applies decisions to state. No I/O, no agent activation here.
//
// Roles (Felix, confirmed):
//   alpha-01 LEADER          allocates tasks, supervises, distributes information. Not assigned build work.
//   alpha-02 VISITOR         code inspection, detects bugs and issues, reports them to the Leader.
//   alpha-03 PROBLEM_SOLVER  fixes reported bugs and blockers, delivers solutions to the Leader.
//   alpha-04 DEVELOPER       core feature implementation.
//   alpha-05 DEVELOPER       core feature implementation.
//
// Task state machine:
//   QUEUED -> ASSIGNED -> IN_REVIEW -> DONE
//   IN_REVIEW -> ISSUE_OPEN -> FIXED -> IN_REVIEW
//   DONE -> ISSUE_OPEN (Leader reopens low-quality work)

export type Role = "LEADER" | "VISITOR" | "PROBLEM_SOLVER" | "DEVELOPER";
export type TaskStatus = "QUEUED" | "ASSIGNED" | "IN_REVIEW" | "ISSUE_OPEN" | "FIXED" | "DONE";

export const ROLE_OF: Record<string, Role> = {
  "alpha-01": "LEADER",
  "alpha-02": "VISITOR",
  "alpha-03": "PROBLEM_SOLVER",
  "alpha-04": "DEVELOPER",
  "alpha-05": "DEVELOPER",
};

export const LEADER = "alpha-01";
export const VISITOR = "alpha-02";
export const PROBLEM_SOLVER = "alpha-03";
export const DEVELOPERS = ["alpha-04", "alpha-05"];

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
  developer: string | null;   // assigned developer
  reviewer: string | null;    // visitor currently inspecting
  fixer: string | null;       // problem solver currently fixing
  qualityScore: number | null; // 0..100, set by the visitor's review
}

export interface SupervisorConfig {
  autoActivate: boolean;      // when false the loop only reports and holds
  activeAgents: string[];     // members released to work
  minQualityScore: number;    // DONE work below this is reopened
}

export type DecisionKind = "ASSIGN" | "REVIEW" | "ASSIGN_FIX" | "REOPEN" | "IDLE_REPORT" | "HOLD";

export interface Decision {
  kind: DecisionKind;
  taskId?: string;
  agent?: string;
  reason: string;
}

export const DEFAULT_CONFIG: SupervisorConfig = {
  autoActivate: true,
  activeAgents: ["alpha-01", "alpha-02", "alpha-03", "alpha-04", "alpha-05"],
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

// One supervisory pass. Returns decisions; the caller applies them.
export function superviseOnce(tasks: Task[], cfg: SupervisorConfig = DEFAULT_CONFIG): Decision[] {
  const out: Decision[] = [];
  const active = new Set(cfg.activeAgents);

  // 1. Quality gate: the Leader reopens weak DONE work to the Problem Solver.
  for (const t of tasks) {
    if (t.status === "DONE" && t.qualityScore !== null && t.qualityScore < cfg.minQualityScore) {
      out.push({ kind: "REOPEN", taskId: t.id, agent: PROBLEM_SOLVER, reason: "quality " + t.qualityScore + " below " + cfg.minQualityScore });
    }
  }

  if (!cfg.autoActivate) {
    const ready = tasks.filter((t) => isReady(t, tasks));
    if (ready.length) out.push({ kind: "HOLD", reason: ready.length + " task(s) ready; autoActivate off" });
    return out;
  }

  const busy = busyAgents(tasks);
  const free = (a: string) => active.has(a) && !busy.has(a);

  // 2. Open issues go to the Problem Solver first.
  for (const t of tasks) {
    if (t.status === "ISSUE_OPEN" && free(PROBLEM_SOLVER)) {
      out.push({ kind: "ASSIGN_FIX", taskId: t.id, agent: PROBLEM_SOLVER, reason: "open issue" });
      busy.add(PROBLEM_SOLVER);
    }
  }

  // 3. Work awaiting inspection (new or re-fixed) goes to the Visitor.
  for (const t of tasks) {
    if ((t.status === "IN_REVIEW" || t.status === "FIXED") && free(VISITOR)) {
      out.push({ kind: "REVIEW", taskId: t.id, agent: VISITOR, reason: t.status === "FIXED" ? "fix ready for re-inspection" : "awaiting inspection" });
      busy.add(VISITOR);
    }
  }

  // 4. Ready tasks go to free developers.
  for (const t of tasks.filter((x) => isReady(x, tasks))) {
    const dev = DEVELOPERS.find((d) => free(d));
    if (!dev) break;
    out.push({ kind: "ASSIGN", taskId: t.id, agent: dev, reason: "ready and developer free" });
    busy.add(dev);
  }

  // 5. Report released members with nothing to do so the Leader can allocate.
  const idle = Array.from(active).filter((a) => a !== LEADER && free(a) && !out.some((d) => d.agent === a));
  if (idle.length) out.push({ kind: "IDLE_REPORT", reason: "idle with no work: " + idle.join(", ") });
  return out;
}

// Apply one decision to a task list. Returns a new list; rejects illegal transitions by throwing.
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
