// Unit tests for Task Auto-Assign. Run: js-exec /workspace/user/cc/autonomy/task_auto_assign_test.ts
import { autoAssign, pickSquad, isProtected, squadPressure, emptyAssignState, defaultAssignConfig, type SquadSpec, type SquadLoad } from "./task_auto_assign.ts";
import { emptyBoard, addTask, scopeFor, validateBoard, type BoardState, type BoardTask, type Category, type Priority } from "../board/bulletin_board.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }
function ok(c: boolean, msg: string) { if (!c) throw new Error(msg); }

const SQUADS: SquadSpec[] = [
  { name: "T1", members: ["a1", "a2"], specializations: ["ROUTINE_DEV", "HEARTBEAT"] },
  { name: "T2", members: ["b1", "b2"], specializations: ["ROUTINE_DEV", "EXT_TOOLS"] },
  { name: "T6", members: ["c1", "c2"], specializations: ["AUDIT", "FRONTEND_UI"] },
];

function task(id: string, category: Category, priority: Priority, createdTick: number, dependsOn: string[] = []): Omit<BoardTask, "status" | "claimedBy" | "squad"> {
  return { id, title: id, phase: "OPS", category, source: "POKE", priority, scope: scopeFor(category), createdTick, dependsOn };
}
function boardOf(list: ReturnType<typeof task>[]): BoardState {
  let b = emptyBoard();
  for (const t of list) b = addTask(b, t);
  return b;
}
function noLoad(): SquadLoad[] { return SQUADS.map((s) => ({ name: s.name, queued: 0, inProgress: 0 })); }
const find = (b: BoardState, id: string) => b.tasks.find((t) => t.id === id)!;

check("routes a routine task to a squad that specializes in its category", () => {
  const r = autoAssign({ board: boardOf([task("A1", "AUDIT", "NORMAL", 1)]), squads: SQUADS, loads: noLoad(), tick: 5 });
  eq(find(r.board, "A1").squad, "T6", "AUDIT goes to T6");
  eq(find(r.board, "A1").status, "CLAIMED", "status claimed");
  eq(r.assigned.length, 1, "one assignment");
});

check("a category no squad specializes in is skipped, not forced", () => {
  const r = autoAssign({ board: boardOf([task("B1", "BUDGET", "NORMAL", 1)]), squads: SQUADS, loads: noLoad(), tick: 5 });
  eq(r.assigned.length, 0, "not assigned");
  eq(r.skipped.length, 1, "skipped");
  eq(find(r.board, "B1").status, "OPEN", "stays OPEN");
});

check("priority: DIRECTIVE is assigned before HIGH, HIGH before NORMAL and LOW", () => {
  const b = boardOf([task("L", "ROUTINE_DEV", "LOW", 1), task("N", "ROUTINE_DEV", "NORMAL", 1), task("H", "ROUTINE_DEV", "HIGH", 1), task("D", "ROUTINE_DEV", "DIRECTIVE", 1)]);
  const r = autoAssign({ board: b, squads: SQUADS, loads: noLoad(), tick: 5, config: { maxAssignmentsPerTick: 2 } });
  eq(r.assigned[0].taskId, "D", "DIRECTIVE first");
  eq(r.assigned[1].taskId, "H", "HIGH second");
});

check("age: among equal priority, the older task is assigned first", () => {
  const b = boardOf([task("NEW", "ROUTINE_DEV", "NORMAL", 9), task("OLD", "ROUTINE_DEV", "NORMAL", 2)]);
  const r = autoAssign({ board: b, squads: SQUADS, loads: noLoad(), tick: 10, config: { maxAssignmentsPerTick: 1 } });
  eq(r.assigned[0].taskId, "OLD", "older task first");
});

check("capacity: an overloaded specialist is skipped when a non-overloaded one exists", () => {
  // Both T1 and T2 specialize in ROUTINE_DEV. T1 is heavily loaded, so T2 must get the task.
  const loads: SquadLoad[] = [{ name: "T1", queued: 20, inProgress: 0 }, { name: "T2", queued: 0, inProgress: 0 }, { name: "T6", queued: 0, inProgress: 0 }];
  const r = autoAssign({ board: boardOf([task("C1", "ROUTINE_DEV", "NORMAL", 1)]), squads: SQUADS, loads, tick: 5 });
  eq(find(r.board, "C1").squad, "T2", "avoids overloaded T1");
});

check("capacity: when every specialist is overloaded, the least loaded one is chosen", () => {
  const loads: SquadLoad[] = [{ name: "T1", queued: 40, inProgress: 0 }, { name: "T2", queued: 30, inProgress: 0 }, { name: "T6", queued: 0, inProgress: 0 }];
  const p = pickSquad(task2("X", "ROUTINE_DEV"), SQUADS, byName(loads), defaultAssignConfig());
  eq(p.squad!.name, "T2", "T2 is the least overloaded specialist");
  ok(p.reason.indexOf("all specialists overloaded") !== -1, "reason notes overload");
});

check("load bump: consecutive tasks spread across specialists instead of piling on one", () => {
  const b = boardOf([task("S1", "ROUTINE_DEV", "NORMAL", 1), task("S2", "ROUTINE_DEV", "NORMAL", 1)]);
  const r = autoAssign({ board: b, squads: SQUADS, loads: noLoad(), tick: 5 });
  ok(find(r.board, "S1").squad !== find(r.board, "S2").squad, "second task goes to the other specialist");
});

check("APEX protection: DECREE, TRIBUNAL_LEGAL, REALLIFE_CALENDAR and STATE_ARCH are never assigned", () => {
  const b = boardOf([task("P1", "DECREE", "DIRECTIVE", 1), task("P2", "TRIBUNAL_LEGAL", "DIRECTIVE", 1), task("P3", "REALLIFE_CALENDAR", "DIRECTIVE", 1), task("P4", "STATE_ARCH", "DIRECTIVE", 1)]);
  const squads: SquadSpec[] = [{ name: "ALL", members: ["x"], specializations: ["DECREE", "TRIBUNAL_LEGAL", "REALLIFE_CALENDAR", "STATE_ARCH"] }];
  const r = autoAssign({ board: b, squads, loads: [{ name: "ALL", queued: 0, inProgress: 0 }], tick: 5 });
  eq(r.assigned.length, 0, "nothing assigned");
  for (const id of ["P1", "P2", "P3", "P4"]) {
    eq(find(r.board, id).status, "FLAGGED_APEX", id + " stays flagged");
    eq(find(r.board, id).squad, null, id + " has no squad");
  }
});

check("APEX protection: isProtected covers all four APEX categories and constitutional scope", () => {
  const mk = (c: Category) => ({ ...task("q", c, "NORMAL", 1), status: "OPEN" as const, claimedBy: [], squad: null });
  ok(isProtected(mk("DECREE")), "DECREE");
  ok(isProtected(mk("TRIBUNAL_LEGAL")), "TRIBUNAL");
  ok(isProtected(mk("REALLIFE_CALENDAR")), "CALENDAR");
  ok(isProtected(mk("STATE_ARCH")), "STATE_ARCH");
  ok(!isProtected(mk("ROUTINE_DEV")), "ROUTINE not protected");
  ok(!isProtected(mk("AUDIT")), "AUDIT not protected");
  ok(isProtected({ ...mk("ROUTINE_DEV"), scope: "CONSTITUTIONAL" }), "constitutional scope protected");
});

check("dependencies: a task with an unfinished dependency is not assigned", () => {
  const b = boardOf([task("DEP", "ROUTINE_DEV", "NORMAL", 1), task("CHILD", "ROUTINE_DEV", "DIRECTIVE", 1, ["DEP"])]);
  const r = autoAssign({ board: b, squads: SQUADS, loads: noLoad(), tick: 5 });
  eq(find(r.board, "CHILD").status, "OPEN", "child waits");
  ok(r.assigned.some((e) => e.taskId === "DEP"), "dependency itself assigned");
  ok(!r.assigned.some((e) => e.taskId === "CHILD"), "child not assigned");
});

check("per-tick cap limits how many tasks are assigned", () => {
  const list = [1, 2, 3, 4, 5].map((i) => task("M" + i, "ROUTINE_DEV", "NORMAL", i));
  const r = autoAssign({ board: boardOf(list), squads: SQUADS, loads: noLoad(), tick: 9, config: { maxAssignmentsPerTick: 2 } });
  eq(r.assigned.length, 2, "capped at 2");
});

check("audit log: every assignment is recorded with tick, squad, priority and reason", () => {
  const r = autoAssign({ board: boardOf([task("G1", "AUDIT", "HIGH", 1)]), squads: SQUADS, loads: noLoad(), tick: 7 });
  eq(r.state.events.length, 1, "one event");
  const e = r.state.events[0];
  eq(e.tick, 7, "tick"); eq(e.squad, "T6", "squad"); eq(e.priority, "HIGH", "priority"); eq(e.seq, 1, "seq");
  ok(e.reason.length > 0, "reason present");
});

check("audit log: skips are recorded so unassigned work is visible", () => {
  const r = autoAssign({ board: boardOf([task("K1", "BUDGET", "NORMAL", 1)]), squads: SQUADS, loads: noLoad(), tick: 3 });
  eq(r.state.skips.length, 1, "skip logged");
  eq(r.state.skips[0].taskId, "K1", "right task");
});

check("audit log is append-only across ticks", () => {
  const a = autoAssign({ board: boardOf([task("Z1", "AUDIT", "NORMAL", 1)]), squads: SQUADS, loads: noLoad(), tick: 1 });
  const b = autoAssign({ board: a.board, squads: SQUADS, loads: noLoad(), tick: 2, state: a.state });
  eq(b.state.events.length, a.state.events.length, "no new work, log unchanged");
  eq(b.state.events[0].seq, 1, "first row kept");
});

check("board remains valid after assignment", () => {
  const r = autoAssign({ board: boardOf([task("V1", "AUDIT", "NORMAL", 1), task("V2", "ROUTINE_DEV", "HIGH", 1)]), squads: SQUADS, loads: noLoad(), tick: 4 });
  eq(validateBoard(r.board).length, 0, "no validation errors");
});

check("inputs are not mutated", () => {
  const b = boardOf([task("I1", "AUDIT", "NORMAL", 1)]);
  const snap = JSON.stringify(b);
  autoAssign({ board: b, squads: SQUADS, loads: noLoad(), tick: 2 });
  eq(JSON.stringify(b), snap, "input board unchanged");
});

check("squadPressure: members divide backlog, empty squad with work is infinite", () => {
  eq(squadPressure(SQUADS[0], { name: "T1", queued: 4, inProgress: 0 }), 2, "4 over 2 members");
  eq(squadPressure({ name: "E", members: [], specializations: [] }, { name: "E", queued: 1, inProgress: 0 }), Infinity, "empty with work");
});

check("defaults: overload threshold 2 per member, cap 10 per tick", () => {
  const c = defaultAssignConfig();
  eq(c.overloadPerMember, 2, "overload");
  eq(c.maxAssignmentsPerTick, 10, "cap");
  eq(emptyAssignState().events.length, 0, "empty state");
});

// Helpers for direct pickSquad calls.
function task2(id: string, category: Category): BoardTask {
  return { ...task(id, category, "NORMAL", 1), status: "OPEN", claimedBy: [], squad: null };
}
function byName(loads: SquadLoad[]): Record<string, SquadLoad> {
  const o: Record<string, SquadLoad> = {};
  for (const l of loads) o[l.name] = l;
  return o;
}

for (const r of results) console.log(r);
console.log(failed === 0 ? "TASK AUTO-ASSIGN TESTS PASSED (" + results.length + ")" : "TASK AUTO-ASSIGN TESTS FAILED: " + failed);
