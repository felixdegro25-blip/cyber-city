// Skill registry: typed actions with transition rules, role rules, and a permission check against the Phase 1 permission table.
import type { CityState, TaskStatus, PermissionRec, AgentRole } from "../state/schema.ts";
import type { ActionKind } from "./provider.ts";

export interface SkillDef {
  kind: ActionKind;
  scope: string;                      // Phase 1 permission scope required
  allowedRoles: AgentRole[];
  from: TaskStatus[];                 // legal source statuses
  to: TaskStatus;                     // resulting status
  requiresAssignee?: "actor" | "any"; // "actor": actor must be the task assignee
}

export const SKILLS: Record<ActionKind, SkillDef> = {
  ASSIGN:            { kind: "ASSIGN",            scope: "tasks:write",  allowedRoles: ["LEAD"],                  from: ["QUEUED"],     to: "ASSIGNED" },
  START_BUILD:       { kind: "START_BUILD",       scope: "tasks:build",  allowedRoles: ["DEV"],                   from: ["ASSIGNED"],   to: "IN_REVIEW", requiresAssignee: "actor" },
  SUBMIT_FOR_REVIEW: { kind: "SUBMIT_FOR_REVIEW", scope: "tasks:build",  allowedRoles: ["DEV"],                   from: ["ASSIGNED"],   to: "IN_REVIEW", requiresAssignee: "actor" },
  REVIEW_PASS:       { kind: "REVIEW_PASS",       scope: "tasks:review", allowedRoles: ["VISITOR"],               from: ["IN_REVIEW"],  to: "FIXED" },
  REVIEW_FAIL:       { kind: "REVIEW_FAIL",       scope: "tasks:review", allowedRoles: ["VISITOR"],               from: ["IN_REVIEW"],  to: "ISSUE_OPEN" },
  OPEN_ISSUE:        { kind: "OPEN_ISSUE",        scope: "tasks:review", allowedRoles: ["VISITOR", "PROBLEMER"],  from: ["IN_REVIEW"],  to: "ISSUE_OPEN" },
  FIX:               { kind: "FIX",               scope: "tasks:fix",    allowedRoles: ["PROBLEMER"],             from: ["ISSUE_OPEN"], to: "FIXED" },
  MARK_DONE:         { kind: "MARK_DONE",         scope: "tasks:write",  allowedRoles: ["LEAD"],                  from: ["FIXED"],      to: "DONE" },
  REOPEN:            { kind: "REOPEN",            scope: "tasks:write",  allowedRoles: ["LEAD"],                  from: ["DONE"],       to: "ASSIGNED" },
};

export type CheckResult = { ok: true } | { ok: false; reason: string };

export function hasPermission(perms: PermissionRec[], agentId: string, scope: string): boolean {
  return perms.some((p) => p.agentId === agentId && p.scope === scope && p.granted === true);
}

// Validates one proposed action against the current state. Pure: returns a reason on denial.
export function checkAction(s: CityState, kind: ActionKind, actor: string, taskId: string, target?: string): CheckResult {
  const skill = SKILLS[kind];
  if (!skill) return { ok: false, reason: "unknown action " + kind };
  const agent = s.agents.find((a) => a.id === actor);
  if (!agent) return { ok: false, reason: "unknown actor " + actor };
  if (!skill.allowedRoles.includes(agent.role)) return { ok: false, reason: actor + " (" + agent.role + ") may not perform " + kind };
  if (!hasPermission(s.permissions, actor, skill.scope)) return { ok: false, reason: actor + " lacks permission " + skill.scope };
  const task = s.tasks.find((t) => t.id === taskId);
  if (!task) return { ok: false, reason: "unknown task " + taskId };
  if (skill.from.indexOf(task.status) < 0) return { ok: false, reason: kind + " illegal from status " + task.status };
  if (kind === "ASSIGN") {
    if (!target) return { ok: false, reason: "ASSIGN requires a target" };
    const tgt = s.agents.find((a) => a.id === target);
    if (!tgt) return { ok: false, reason: "ASSIGN target unknown: " + target };
    if (tgt.role !== "DEV") return { ok: false, reason: "ASSIGN target must be a builder: " + target };
  }
  if (skill.requiresAssignee === "actor" && task.assignee !== actor) return { ok: false, reason: actor + " is not the assignee of " + taskId };
  return { ok: true };
}

// Applies a validated action. Caller must have run checkAction first. Returns a new state (no mutation of input).
export function applySkill(s: CityState, kind: ActionKind, actor: string, taskId: string, target?: string): CityState {
  const skill = SKILLS[kind];
  const tasks = s.tasks.map((t) => {
    if (t.id !== taskId) return t;
    let assignee = t.assignee;
    if (kind === "ASSIGN") {
      if (!target) throw new Error("ASSIGN requires a target");
      assignee = target;
    }
    return { ...t, status: skill.to, assignee };
  });
  return { ...s, tasks };
}
