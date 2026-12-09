// Agent provider interface. A provider inspects a read-only view of the squad and proposes actions.
// Providers never mutate state. The runtime validates every proposed action before applying it.
import type { CityState, TaskStatus } from "../state/schema.ts";

export type ActionKind =
  | "ASSIGN" | "START_BUILD" | "SUBMIT_FOR_REVIEW" | "REVIEW_PASS" | "REVIEW_FAIL"
  | "OPEN_ISSUE" | "FIX" | "MARK_DONE" | "REOPEN";

export interface ProposedAction {
  kind: ActionKind;
  actor: string;     // agent id
  taskId: string;
  target?: string;   // optional assignee id for ASSIGN
}

export interface ProviderView {
  tick: number;
  agents: { id: string; role: string }[];
  tasks: { id: string; status: TaskStatus; assignee: string | null }[];
}

export interface AgentProvider {
  readonly name: string;
  propose(view: ProviderView): ProposedAction[];
}

export function viewOf(s: CityState): ProviderView {
  return {
    tick: s.tick,
    agents: s.agents.map((a) => ({ id: a.id, role: a.role })),
    tasks: s.tasks.map((t) => ({ id: t.id, status: t.status, assignee: t.assignee })),
  };
}

// Deterministic baseline. Pure function of the view; no randomness, no clock.
// Lead assigns queued tasks to builders, builders start on assigned tasks, reviewer reviews in-review tasks,
// fixer fixes open issues, lead marks fixed tasks done. Each task gets at most one proposal per tick.
export class HeuristicProvider implements AgentProvider {
  readonly name = "heuristic";
  private readonly builders: string[];
  private readonly lead: string | null;
  private readonly reviewer: string | null;
  private readonly fixer: string | null;

  constructor(roleMap?: { lead?: string; reviewer?: string; fixer?: string; builders?: string[] }) {
    this.lead = roleMap?.lead ?? "vance-01";
    this.reviewer = roleMap?.reviewer ?? "kora-02";
    this.fixer = roleMap?.fixer ?? "cipher-03";
    this.builders = roleMap?.builders ?? ["torin-04", "nyx-05"];
  }

  propose(view: ProviderView): ProposedAction[] {
    const out: ProposedAction[] = [];
    let rr = 0;
    for (const t of view.tasks) {
      if (t.status === "QUEUED" && this.lead) {
        const target = this.builders[rr % this.builders.length];
        rr++;
        out.push({ kind: "ASSIGN", actor: this.lead, taskId: t.id, target });
      } else if (t.status === "ASSIGNED" && t.assignee) {
        out.push({ kind: "START_BUILD", actor: t.assignee, taskId: t.id });
      } else if (t.status === "IN_REVIEW" && this.reviewer) {
        out.push({ kind: "REVIEW_PASS", actor: this.reviewer, taskId: t.id });
      } else if (t.status === "ISSUE_OPEN" && this.fixer) {
        out.push({ kind: "FIX", actor: this.fixer, taskId: t.id });
      } else if (t.status === "FIXED" && this.lead) {
        out.push({ kind: "MARK_DONE", actor: this.lead, taskId: t.id });
      }
    }
    return out;
  }
}
