// Schwarzes Brett: autonomous task board for Cyber-City. Pure state transitions, no I/O.
// Routine items are claimed and executed by agent squads without APEX-00 approval. Constitutional items are flagged for APEX-00 review and cannot be closed by agents.

export type BoardStatus = "OPEN" | "CLAIMED" | "IN_PROGRESS" | "REVIEW" | "DONE" | "BLOCKED" | "FLAGGED_APEX";
export type Priority = "DIRECTIVE" | "HIGH" | "NORMAL" | "LOW";
export type Scope = "ROUTINE" | "CONSTITUTIONAL";
export type Source = "POKE" | "PARLIAMENT" | "APEX00";

// The six functional areas on the board. Each category fixes its permission, so an item cannot be autonomous by accident.
export type Category = "ROUTINE_DEV" | "HEARTBEAT" | "BUDGET" | "DISTRICT" | "DECREE" | "AUDIT" | "FRONTEND_UI" | "TRIBUNAL_LEGAL" | "EXT_TOOLS" | "ASMC_MORALE" | "REALLIFE_CALENDAR" | "STATE_ARCH"
  | "CYBER_DEFENSE" | "QUANTUM_GRID" | "BLACK_MARKET" | "ORBITAL_LOGISTICS" | "ARCHITECTURE_CIVIC" | "DIPLOMACY_INTER_SYSTEM" | "BIOMED_AUGMENTATION" | "RECYCLING_WASTE" | "ENERGY_FUSION" | "ENTERTAINMENT_HOLODECK" | "TRADING_MARKET";
export const ALL_CATEGORIES: Category[] = ["ROUTINE_DEV", "HEARTBEAT", "BUDGET", "DISTRICT", "DECREE", "AUDIT", "FRONTEND_UI", "TRIBUNAL_LEGAL", "EXT_TOOLS", "ASMC_MORALE", "REALLIFE_CALENDAR", "STATE_ARCH",
  "CYBER_DEFENSE", "QUANTUM_GRID", "BLACK_MARKET", "ORBITAL_LOGISTICS", "ARCHITECTURE_CIVIC", "DIPLOMACY_INTER_SYSTEM", "BIOMED_AUGMENTATION", "RECYCLING_WASTE", "ENERGY_FUSION", "ENTERTAINMENT_HOLODECK", "TRADING_MARKET"];
export type Permission = "AUTONOMOUS" | "APEX_LOCKED";
export const CATEGORIES: Record<Category, { label: string; permission: Permission; peerReview: boolean }> = {
  ROUTINE_DEV: { label: "Routine-Tasks (Dev & Maintenance)", permission: "AUTONOMOUS", peerReview: false },
  HEARTBEAT: { label: "Heartbeat- & Runner-Checks", permission: "AUTONOMOUS", peerReview: false },
  BUDGET: { label: "Budget & Treasury-Balancing", permission: "AUTONOMOUS", peerReview: false },
  DISTRICT: { label: "Distrikts-Ausbau & Roster", permission: "AUTONOMOUS", peerReview: false },
  DECREE: { label: "Dekrete & Verfassungs-Tasks", permission: "APEX_LOCKED", peerReview: false },
  AUDIT: { label: "Audit & Code-Reviews", permission: "AUTONOMOUS", peerReview: true },
  FRONTEND_UI: { label: "Frontend & UI-Updates", permission: "AUTONOMOUS", peerReview: true },
  TRIBUNAL_LEGAL: { label: "Rechtsprechung & Tribunal", permission: "APEX_LOCKED", peerReview: false },
  EXT_TOOLS: { label: "Externe Tool-Pipelines", permission: "AUTONOMOUS", peerReview: true },
  ASMC_MORALE: { label: "Squad-Morale & ASMC-Health", permission: "AUTONOMOUS", peerReview: true },
  REALLIFE_CALENDAR: { label: "Reallife-Sync & Kalender", permission: "APEX_LOCKED", peerReview: false },
  STATE_ARCH: { label: "State-Architektur & DB-Sync", permission: "APEX_LOCKED", peerReview: false },
  CYBER_DEFENSE: { label: "Cyber-Defense & SEC_OPS", permission: "AUTONOMOUS", peerReview: true },
  QUANTUM_GRID: { label: "Quantum-Grid & AI-Synthetics", permission: "APEX_LOCKED", peerReview: false },
  BLACK_MARKET: { label: "Black Market & Underground D8", permission: "APEX_LOCKED", peerReview: false },
  ORBITAL_LOGISTICS: { label: "Orbital-Logistik & Comm-Satelliten", permission: "AUTONOMOUS", peerReview: true },
  ARCHITECTURE_CIVIC: { label: "Civic-Architektur & Stadtbau", permission: "AUTONOMOUS", peerReview: true },
  DIPLOMACY_INTER_SYSTEM: { label: "Diplomatie & Inter-System", permission: "APEX_LOCKED", peerReview: false },
  BIOMED_AUGMENTATION: { label: "Biomed-Augmentation", permission: "APEX_LOCKED", peerReview: false },
  RECYCLING_WASTE: { label: "Recycling & Abfallwirtschaft", permission: "AUTONOMOUS", peerReview: false },
  ENERGY_FUSION: { label: "Fusionsenergie & Netz", permission: "AUTONOMOUS", peerReview: true },
  ENTERTAINMENT_HOLODECK: { label: "Unterhaltung & Holodeck", permission: "AUTONOMOUS", peerReview: false },
  TRADING_MARKET: { label: "Handelsdistrikt D10 & Paper-Trading", permission: "AUTONOMOUS", peerReview: true },
};

export interface BoardTask {
  id: string;
  title: string;
  phase: string;              // "P1".."P10" or "OPS"
  category: Category;
  source: Source;
  priority: Priority;
  scope: Scope;
  status: BoardStatus;
  claimedBy: string[];        // squad member ids
  squad: string | null;
  createdTick: number;
  dependsOn: string[];
}

export interface BoardState { version: number; tick: number; tasks: BoardTask[]; log: { seq: number; tick: number; taskId: string; kind: string; actor: string }[]; }

export const BOARD_VERSION = 1;
const ROUTE: Record<BoardStatus, BoardStatus[]> = {
  OPEN: ["CLAIMED", "FLAGGED_APEX", "BLOCKED"],
  CLAIMED: ["IN_PROGRESS", "BLOCKED", "OPEN"],
  IN_PROGRESS: ["REVIEW", "BLOCKED"],
  REVIEW: ["DONE", "IN_PROGRESS"],
  BLOCKED: ["OPEN", "IN_PROGRESS"],
  FLAGGED_APEX: ["OPEN"],
  DONE: [],
};

export function canMove(from: BoardStatus, to: BoardStatus): boolean {
  return ROUTE[from].indexOf(to) !== -1;
}

export function emptyBoard(): BoardState { return { version: BOARD_VERSION, tick: 0, tasks: [], log: [] }; }

// Scope must agree with the category permission: APEX-locked categories are CONSTITUTIONAL, all others ROUTINE.
export function scopeFor(c: Category): Scope {
  return CATEGORIES[c].permission === "APEX_LOCKED" ? "CONSTITUTIONAL" : "ROUTINE";
}

export function addTask(s: BoardState, t: Omit<BoardTask, "status" | "claimedBy" | "squad">): BoardState {
  if (s.tasks.some((x) => x.id === t.id)) throw new Error("duplicate task " + t.id);
  if (!(t.category in CATEGORIES)) throw new Error("unknown category for " + t.id);
  if (t.scope !== scopeFor(t.category)) throw new Error("scope " + t.scope + " conflicts with category " + t.category + " for " + t.id);
  // Constitutional items always start flagged for APEX-00 review.
  const status: BoardStatus = t.scope === "CONSTITUTIONAL" ? "FLAGGED_APEX" : "OPEN";
  const rec: BoardTask = { ...t, status, claimedBy: [], squad: null };
  return logEvent({ ...s, tasks: s.tasks.concat([rec]) }, t.id, "POSTED", t.source);
}

function find(s: BoardState, id: string): BoardTask {
  const t = s.tasks.find((x) => x.id === id);
  if (!t) throw new Error("unknown task " + id);
  return t;
}

function setStatus(s: BoardState, id: string, to: BoardStatus, kind: string, actor: string): BoardState {
  const t = find(s, id);
  if (!canMove(t.status, to)) throw new Error("illegal " + t.status + " -> " + to + " for " + id);
  const tasks = s.tasks.map((x) => (x.id === id ? { ...x, status: to } : x));
  return logEvent({ ...s, tasks }, id, kind, actor);
}

// Claim is allowed only for ROUTINE items whose dependencies are DONE.
export function claim(s: BoardState, id: string, squad: string, members: string[]): BoardState {
  const t = find(s, id);
  if (t.scope !== "ROUTINE") throw new Error("constitutional item " + id + " needs APEX-00 review");
  for (const d of t.dependsOn) {
    const dep = find(s, d);
    if (dep.status !== "DONE") throw new Error("dependency " + d + " not done");
  }
  if (members.length === 0) throw new Error("claim needs members");
  const tasks = s.tasks.map((x) => (x.id === id ? { ...x, claimedBy: members, squad } : x));
  const next = { ...s, tasks };
  return setStatus(next, id, "CLAIMED", "CLAIMED", squad);
}

export function start(s: BoardState, id: string, actor: string): BoardState { return setStatus(s, id, "IN_PROGRESS", "STARTED", actor); }
export function submitReview(s: BoardState, id: string, actor: string): BoardState { return setStatus(s, id, "REVIEW", "REVIEW", actor); }

// Only a reviewer outside the claiming squad can mark DONE.
export function complete(s: BoardState, id: string, reviewer: string): BoardState {
  const t = find(s, id);
  if (t.claimedBy.indexOf(reviewer) !== -1) throw new Error("reviewer must be outside the claiming squad");
  return setStatus(s, id, "DONE", "DONE", reviewer);
}

export function block(s: BoardState, id: string, actor: string): BoardState { return setStatus(s, id, "BLOCKED", "BLOCKED", actor); }

// APEX-00 can clear a flagged constitutional item back to OPEN.
export function apexRelease(s: BoardState, id: string): BoardState { return setStatus(s, id, "OPEN", "APEX_RELEASE", "APEX-00"); }

function logEvent(s: BoardState, taskId: string, kind: string, actor: string): BoardState {
  const seq = s.log.length ? s.log[s.log.length - 1].seq + 1 : 1;
  return { ...s, log: s.log.concat([{ seq, tick: s.tick, taskId, kind, actor }]) };
}

// Filters for the board views. Each field is optional; omitted fields match everything.
export interface BoardFilter { category?: Category; scope?: Scope; status?: BoardStatus; permission?: Permission; }
export function filterTasks(s: BoardState, f: BoardFilter): BoardTask[] {
  return s.tasks.filter((t) =>
    (f.category === undefined || t.category === f.category) &&
    (f.scope === undefined || t.scope === f.scope) &&
    (f.status === undefined || t.status === f.status) &&
    (f.permission === undefined || CATEGORIES[t.category].permission === f.permission));
}

// Counts open, claimed and done work per category, for the HUD and status reports.
export function countByCategory(s: BoardState): Record<Category, number> {
  const out = Object.fromEntries(ALL_CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const t of s.tasks) out[t.category] += 1;
  return out;
}

export function validateBoard(s: BoardState): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const t of s.tasks) {
    if (ids.has(t.id)) errs.push("duplicate " + t.id);
    ids.add(t.id);
    if (!(t.category in CATEGORIES)) errs.push("unknown category " + t.category + " on " + t.id);
    else if (t.scope !== scopeFor(t.category)) errs.push("scope/category mismatch on " + t.id);
    if (t.scope === "CONSTITUTIONAL" && t.status === "OPEN") errs.push("constitutional " + t.id + " open without review");
  }
  for (const t of s.tasks) for (const d of t.dependsOn) if (!ids.has(d)) errs.push(t.id + " depends on unknown " + d);
  return errs;
}
