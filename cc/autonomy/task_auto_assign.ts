// Task Auto-Assign (Module 3). Pure: routes OPEN routine board tasks to the best-suited squad.
// Priority order: DIRECTIVE (the spec's CRITICAL tier) then HIGH, then NORMAL, LOW. Among equals, older tasks first.
// Capacity: a squad that is already overloaded is skipped while a non-overloaded specialist exists.
// APEX protection: APEX-locked and CONSTITUTIONAL tasks are never assigned; they stay where they are.
// Academy gate (optional): when an Academy state is passed, only members holding a valid certification for the task category
// are eligible. Uncertified members are never put on a claim. Without an Academy state the behaviour is unchanged.
import { claim, scopeFor, CATEGORIES, type BoardState, type BoardTask, type Category, type Priority } from "../board/bulletin_board.ts";
import { isCertified, type AcademyState } from "../city/academy_exam.ts";

export const ASSIGN_VERSION = 1;
export const OVERLOAD_PER_MEMBER = 2;   // backlog per member above this counts as overloaded
export const MAX_ASSIGNMENTS_PER_TICK = 10;
export const PRIORITY_RANK: Record<Priority, number> = { DIRECTIVE: 0, HIGH: 1, NORMAL: 2, LOW: 3 };
export const APEX_LOCKED: Category[] = ["DECREE", "TRIBUNAL_LEGAL", "REALLIFE_CALENDAR", "STATE_ARCH"];

// Specialization: which board categories each squad is suited to. Configuration, not hardcoded logic.
export interface SquadSpec { name: string; members: string[]; specializations: Category[]; }
export interface SquadLoad { name: string; queued: number; inProgress: number; }
export interface AssignConfig { overloadPerMember: number; maxAssignmentsPerTick: number; }
export interface AssignEvent { seq: number; tick: number; taskId: string; squad: string; priority: Priority; reason: string; }
export interface SkipEvent { tick: number; taskId: string; reason: string; }
export interface AssignState { version: number; seq: number; events: AssignEvent[]; skips: SkipEvent[]; }
export interface AssignResult { board: BoardState; state: AssignState; assigned: AssignEvent[]; skipped: SkipEvent[]; }

export function emptyAssignState(): AssignState { return { version: ASSIGN_VERSION, seq: 0, events: [], skips: [] }; }

export function defaultAssignConfig(over: Partial<AssignConfig> = {}): AssignConfig {
  return {
    overloadPerMember: over.overloadPerMember ?? OVERLOAD_PER_MEMBER,
    maxAssignmentsPerTick: over.maxAssignmentsPerTick ?? MAX_ASSIGNMENTS_PER_TICK,
  };
}

// APEX protection covers the four APEX categories, any APEX-permission category, and constitutional scope.
export function isProtected(t: BoardTask): boolean {
  return APEX_LOCKED.indexOf(t.category) !== -1 || CATEGORIES[t.category].permission === "APEX_LOCKED" || t.scope !== scopeFor(t.category) || t.scope === "CONSTITUTIONAL";
}

// Backlog per member. A squad with no members and any backlog is treated as fully overloaded.
export function squadPressure(sq: SquadSpec, load: SquadLoad | undefined): number {
  const work = load ? load.queued + load.inProgress : 0;
  if (sq.members.length === 0) return work > 0 ? Infinity : 0;
  return work / sq.members.length;
}

// Candidate ordering. Filters to specialists, then prefers non-overloaded ones, then the lightest pressure, then name.
export function pickSquad(task: BoardTask, squads: SquadSpec[], loads: Record<string, SquadLoad>, cfg: AssignConfig): { squad: SquadSpec | null; reason: string } {
  const specialists = squads.filter((s) => s.specializations.indexOf(task.category) !== -1 && s.members.length > 0);
  if (specialists.length === 0) return { squad: null, reason: "no squad specializes in " + task.category };
  const scored = specialists.map((s) => ({ s, p: squadPressure(s, loads[s.name]) }));
  const open = scored.filter((x) => x.p <= cfg.overloadPerMember);
  const pool = open.length > 0 ? open : scored;
  pool.sort((a, b) => a.p - b.p || (a.s.name < b.s.name ? -1 : a.s.name > b.s.name ? 1 : 0));
  const best = pool[0];
  if (open.length === 0) return { squad: best.s, reason: "all specialists overloaded; least loaded " + best.s.name + " chosen" };
  return { squad: best.s, reason: best.s.name + " specializes in " + task.category + " at pressure " + best.p.toFixed(2) };
}

// Academy gate: keeps only members with a valid certification for the category. Input squads are not mutated.
export function certifiedSquads(squads: SquadSpec[], academy: AcademyState, category: Category, tick: number): SquadSpec[] {
  return squads.map((s) => ({ ...s, members: s.members.filter((m) => isCertified(academy, m, category, tick)) }));
}

// Eligible: OPEN, not protected, and every dependency is DONE. Ordered by priority, then age, then id.
function eligible(board: BoardState): BoardTask[] {
  const done = new Set(board.tasks.filter((t) => t.status === "DONE").map((t) => t.id));
  return board.tasks
    .filter((t) => t.status === "OPEN" && !isProtected(t) && t.dependsOn.every((d) => done.has(d)))
    .sort((a, b) => (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) || (a.createdTick - b.createdTick) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Citizens currently bound to a live (not yet DONE) task. A member in this set is not eligible for a new claim.
export function occupiedMembers(board: BoardState): Set<string> {
  const busy = new Set<string>();
  for (const t of board.tasks) if (t.status === "CLAIMED" || t.status === "IN_PROGRESS" || t.status === "REVIEW") for (const m of t.claimedBy) busy.add(m);
  return busy;
}

// One assignment pass. Inputs are never mutated. Each assignment bumps the chosen squad's load so later tasks spread out.
export function autoAssign(input: { board: BoardState; squads: SquadSpec[]; loads: SquadLoad[]; tick: number; state?: AssignState; config?: Partial<AssignConfig>; academy?: AcademyState }): AssignResult {
  const cfg = defaultAssignConfig(input.config);
  let board: BoardState = { ...input.board, tasks: input.board.tasks.slice(), log: input.board.log.slice() };
  let state: AssignState = input.state ? { ...input.state, events: input.state.events.slice(), skips: input.state.skips.slice() } : emptyAssignState();
  const loads: Record<string, SquadLoad> = {};
  for (const l of input.loads) loads[l.name] = { ...l };
  const assigned: AssignEvent[] = [];
  const skipped: SkipEvent[] = [];

  for (const t of eligible(input.board)) {
    if (assigned.length >= cfg.maxAssignmentsPerTick) break;
    // Occupancy: a citizen bound to a live task (CLAIMED, IN_PROGRESS or REVIEW) is not put on a second one.
    const busy = occupiedMembers(board);
    const free = (sq: SquadSpec): SquadSpec => ({ ...sq, members: sq.members.filter((m) => !busy.has(m)) });
    const base = input.academy ? certifiedSquads(input.squads, input.academy, t.category, input.tick) : input.squads;
    const squads = base.map(free);
    const pick = pickSquad(t, squads, loads, cfg);
    if (pick.squad === null) {
      const reason = input.academy && input.squads.some((s) => s.specializations.indexOf(t.category) !== -1)
        ? "no certified member for " + t.category + " in a specialist squad; Academy exam required"
        : pick.reason;
      skipped.push({ tick: input.tick, taskId: t.id, reason });
      continue;
    }
    try {
      board = claim({ ...board, tick: input.tick }, t.id, pick.squad.name, pick.squad.members.slice());
    } catch (e) {
      skipped.push({ tick: input.tick, taskId: t.id, reason: "board rejected claim: " + (e instanceof Error ? e.message : String(e)) });
      continue;
    }
    const seq = state.seq + 1;
    const ev: AssignEvent = { seq, tick: input.tick, taskId: t.id, squad: pick.squad.name, priority: t.priority, reason: pick.reason };
    state = { ...state, seq, events: state.events.concat([ev]) };
    assigned.push(ev);
    const cur = loads[pick.squad.name] ?? { name: pick.squad.name, queued: 0, inProgress: 0 };
    loads[pick.squad.name] = { ...cur, queued: cur.queued + 1 };
  }
  for (const s of skipped) state = { ...state, skips: state.skips.concat([s]) };
  return { board, state, assigned, skipped };
}
