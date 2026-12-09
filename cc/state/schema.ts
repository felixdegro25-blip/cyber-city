// Phase 1 state schemas for Cyber-City: agents, districts, projects, tasks, resources, events, permissions.
// Pure types plus validators. No I/O. validateState returns a list of problems (empty means valid).
export const SCHEMA_VERSION = 1;

export type AgentRole = "LEAD" | "VISITOR" | "PROBLEMER" | "DEV";
export interface AgentRec { id: string; name: string; role: AgentRole; district: string; }

export interface DistrictRec { id: string; name: string; capacity: number; }

export type ProjectStatus = "PLANNED" | "ACTIVE" | "PAUSED" | "DONE";
export interface ProjectRec { id: string; title: string; status: ProjectStatus; owner: string; }

export type TaskStatus = "QUEUED" | "ASSIGNED" | "IN_REVIEW" | "ISSUE_OPEN" | "FIXED" | "DONE";
export interface TaskRec { id: string; projectId: string; status: TaskStatus; assignee: string | null; }

export interface ResourceRec { id: string; kind: string; amount: number; owner: string; }

export interface EventRec { seq: number; tick: number; kind: string; actor: string; detail: string; }

export interface PermissionRec { agentId: string; scope: string; granted: boolean; }

export interface CityState {
  schemaVersion: number;
  tick: number;
  lastTickId: string | null;
  agents: AgentRec[];
  districts: DistrictRec[];
  projects: ProjectRec[];
  tasks: TaskRec[];
  resources: ResourceRec[];
  events: EventRec[];
  permissions: PermissionRec[];
}

const AGENT_ROLES: AgentRole[] = ["LEAD", "VISITOR", "PROBLEMER", "DEV"];
const PROJECT_STATUSES: ProjectStatus[] = ["PLANNED", "ACTIVE", "PAUSED", "DONE"];
const TASK_STATUSES: TaskStatus[] = ["QUEUED", "ASSIGNED", "IN_REVIEW", "ISSUE_OPEN", "FIXED", "DONE"];

export function emptyState(): CityState {
  return { schemaVersion: SCHEMA_VERSION, tick: 0, lastTickId: null, agents: [], districts: [], projects: [], tasks: [], resources: [], events: [], permissions: [] };
}

export function validateState(s: any): string[] {
  const errs: string[] = [];
  if (!s || typeof s !== "object") return ["state is not an object"];
  if (s.schemaVersion !== SCHEMA_VERSION) errs.push("schemaVersion must be " + SCHEMA_VERSION);
  if (!Number.isInteger(s.tick) || s.tick < 0) errs.push("tick must be a non-negative integer");
  if (s.lastTickId !== null && typeof s.lastTickId !== "string") errs.push("lastTickId must be string or null");
  const lists = ["agents", "districts", "projects", "tasks", "resources", "events", "permissions"];
  for (const k of lists) if (!Array.isArray(s[k])) errs.push(k + " must be an array");
  if (errs.length) return errs;

  const uniq = (arr: any[], key: string, label: string) => {
    const seen = new Set<string>();
    for (const r of arr) {
      if (typeof r[key] !== "string" || r[key].length === 0) { errs.push(label + " has missing " + key); continue; }
      if (seen.has(r[key])) errs.push("duplicate " + label + " " + key + ": " + r[key]);
      seen.add(r[key]);
    }
    return seen;
  };
  const agentIds = uniq(s.agents, "id", "agent");
  const districtIds = uniq(s.districts, "id", "district");
  const projectIds = uniq(s.projects, "id", "project");
  uniq(s.tasks, "id", "task");
  uniq(s.resources, "id", "resource");

  for (const a of s.agents) {
    if (!AGENT_ROLES.includes(a.role)) errs.push("agent " + a.id + " has invalid role");
    if (!districtIds.has(a.district)) errs.push("agent " + a.id + " references unknown district " + a.district);
  }
  for (const d of s.districts) if (!Number.isInteger(d.capacity) || d.capacity < 0) errs.push("district " + d.id + " capacity invalid");
  for (const p of s.projects) {
    if (!PROJECT_STATUSES.includes(p.status)) errs.push("project " + p.id + " has invalid status");
    if (!agentIds.has(p.owner)) errs.push("project " + p.id + " owner unknown: " + p.owner);
  }
  for (const t of s.tasks) {
    if (!TASK_STATUSES.includes(t.status)) errs.push("task " + t.id + " has invalid status");
    if (!projectIds.has(t.projectId)) errs.push("task " + t.id + " references unknown project " + t.projectId);
    if (t.assignee !== null && !agentIds.has(t.assignee)) errs.push("task " + t.id + " assignee unknown: " + t.assignee);
  }
  for (const r of s.resources) {
    if (!Number.isFinite(r.amount) || r.amount < 0) errs.push("resource " + r.id + " amount invalid");
    if (!agentIds.has(r.owner) && r.owner !== "CITY") errs.push("resource " + r.id + " owner unknown: " + r.owner);
  }
  let lastSeq = 0;
  for (const e of s.events) {
    if (!Number.isInteger(e.seq) || e.seq <= lastSeq) { errs.push("event seq must be strictly increasing"); break; }
    lastSeq = e.seq;
  }
  const seenPerm = new Set<string>();
  for (const p of s.permissions) {
    const key = p.agentId + "|" + p.scope;
    if (seenPerm.has(key)) errs.push("duplicate permission " + key);
    seenPerm.add(key);
    if (!agentIds.has(p.agentId)) errs.push("permission references unknown agent " + p.agentId);
    if (typeof p.granted !== "boolean") errs.push("permission " + key + " granted must be boolean");
  }
  return errs;
}
