// Unit tests for Auto Self-Heal. Run: js-exec /workspace/user/cc/autonomy/self_heal_test.ts
import { healTick, applyOutcomes, emptyHealState, isApexLocked, defaultConfig, type SquadRoster, type HealState } from "./self_heal.ts";
import { emptyBoard, addTask, claim, start, scopeFor, validateBoard, type BoardState, type Category } from "../board/bulletin_board.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }
function ok(c: boolean, msg: string) { if (!c) throw new Error(msg); }

const SQUADS: SquadRoster[] = [
  { name: "T1", members: ["a1", "a2"] },
  { name: "T2", members: ["b1", "b2"] },
  { name: "T6", members: ["c1", "c2"] },
];

// Builds a board with one ROUTINE task claimed by T2 and one APEX-locked task claimed nowhere.
function boardWith(category: Category, id: string, squad: string | null, status: "CLAIMED" | "IN_PROGRESS" | "OPEN" | "FLAGGED_APEX"): BoardState {
  let b = emptyBoard();
  b = addTask(b, { id, title: id, phase: "OPS", category, source: "POKE", priority: "NORMAL", scope: scopeFor(category), createdTick: 0, dependsOn: [] });
  if (status === "CLAIMED" || status === "IN_PROGRESS") {
    const members = squad === "T1" ? ["a1", "a2"] : ["b1", "b2"];
    b = claim(b, id, squad ?? "T2", members);
    if (status === "IN_PROGRESS") b = start(b, id, squad ?? "T2");
  }
  return b;
}

check("normal recovery: a successful outcome clears failures and keeps the task", () => {
  const b = boardWith("ROUTINE_DEV", "R1", "T1", "IN_PROGRESS");
  let h: HealState = emptyHealState();
  h = applyOutcomes(b, h, [{ taskId: "R1", tick: 1, ok: false }, { taskId: "R1", tick: 2, ok: false }]);
  h = applyOutcomes(b, h, [{ taskId: "R1", tick: 3, ok: true }]);
  const r = healTick({ board: b, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(r.newIncidents.length, 0, "no incident after recovery");
  eq(r.board.tasks[0].status, "IN_PROGRESS", "status untouched");
  eq(r.heal.health["R1"].consecutiveFailures, 0, "failures cleared");
});

check("threshold: two consecutive failures do not trigger (max is 3)", () => {
  const b = boardWith("ROUTINE_DEV", "R2", "T1", "IN_PROGRESS");
  const outcomes = [{ taskId: "R2", tick: 1, ok: false }, { taskId: "R2", tick: 1, ok: false }];
  const h = applyOutcomes(b, emptyHealState(), outcomes);
  const r = healTick({ board: b, heal: h, squads: SQUADS, outcomes: [], tick: 1 });
  eq(r.newIncidents.length, 0, "no incident below threshold");
});

check("threshold: three consecutive failures trigger a fallback route from T2 to T6", () => {
  const b = boardWith("ROUTINE_DEV", "R3", "T2", "CLAIMED");
  const outcomes = [1, 2, 3].map((t) => ({ taskId: "R3", tick: t, ok: false }));
  const h = applyOutcomes(b, emptyHealState(), outcomes);
  const r = healTick({ board: b, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(r.newIncidents.length, 1, "one incident");
  eq(r.newIncidents[0].action, "FALLBACK_ROUTE", "action");
  eq(r.newIncidents[0].toSquad, "T6", "rerouted to T6");
  eq(r.board.tasks[0].squad, "T6", "board squad is T6");
  eq(r.board.tasks[0].status, "CLAIMED", "status kept on fallback");
  eq(r.board.tasks[0].claimedBy.join(","), "c1,c2", "T6 members claimed");
});

check("fallback is single-use: a second failure after fallback soft-resets", () => {
  const b = boardWith("ROUTINE_DEV", "R4", "T2", "CLAIMED");
  let h = applyOutcomes(b, emptyHealState(), [1, 2, 3].map((t) => ({ taskId: "R4", tick: t, ok: false })));
  let r = healTick({ board: b, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(r.newIncidents[0].action, "FALLBACK_ROUTE", "first is fallback");
  const b2 = r.board;
  h = applyOutcomes(b2, r.heal, [4, 5, 6].map((t) => ({ taskId: "R4", tick: t, ok: false })));
  r = healTick({ board: b2, heal: h, squads: SQUADS, outcomes: [], tick: 6 });
  eq(r.newIncidents.length, 1, "second incident");
  eq(r.newIncidents[0].action, "SOFT_RESET", "second is soft reset");
  eq(r.board.tasks[0].status, "OPEN", "reset to OPEN");
  eq(r.board.tasks[0].squad, null, "reset clears squad");
  eq(r.board.tasks[0].claimedBy.length, 0, "reset clears claims");
});

check("timeout: a task with no progress for the timeout window is healed", () => {
  const b = boardWith("ROUTINE_DEV", "R5", "T1", "IN_PROGRESS");
  const r = healTick({ board: b, heal: emptyHealState(), squads: SQUADS, outcomes: [], tick: 3, config: { timeoutTicks: 3 } });
  eq(r.newIncidents.length, 1, "one incident from timeout");
  ok(r.newIncidents[0].reason.indexOf("no progress") !== -1, "reason mentions no progress");
});

check("timeout: a task that is not yet past the window is left alone", () => {
  const b = boardWith("ROUTINE_DEV", "R6", "T1", "IN_PROGRESS");
  const r = healTick({ board: b, heal: emptyHealState(), squads: SQUADS, outcomes: [], tick: 2, config: { timeoutTicks: 3 } });
  eq(r.newIncidents.length, 0, "no incident before timeout");
});

check("APEX veto: DECREE task is alerted and never reset or reassigned", () => {
  const b = boardWith("DECREE", "D1", null, "FLAGGED_APEX");
  const bClaimed: BoardState = { ...b, tasks: b.tasks.map((t) => ({ ...t, status: "CLAIMED" as const, squad: "T2", claimedBy: ["b1", "b2"] })) };
  const h = applyOutcomes(bClaimed, emptyHealState(), [1, 2, 3].map((t) => ({ taskId: "D1", tick: t, ok: false })));
  const r = healTick({ board: bClaimed, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(r.newIncidents.length, 1, "one APEX alert");
  eq(r.newIncidents[0].action, "APEX_ALERT", "APEX_ALERT action");
  eq(r.board.tasks[0].status, "CLAIMED", "status untouched");
  eq(r.board.tasks[0].squad, "T2", "squad untouched (no reassign)");
  ok(r.newIncidents[0].reason.indexOf("Manual intervention") !== -1, "manual intervention text");
});

check("APEX veto: alert is raised once, not on every tick", () => {
  const b = boardWith("DECREE", "D2", null, "FLAGGED_APEX");
  const bClaimed: BoardState = { ...b, tasks: b.tasks.map((t) => ({ ...t, status: "CLAIMED" as const, squad: "T2", claimedBy: ["b1", "b2"] })) };
  let h = applyOutcomes(bClaimed, emptyHealState(), [1, 2, 3].map((t) => ({ taskId: "D2", tick: t, ok: false })));
  let r = healTick({ board: bClaimed, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(r.newIncidents.length, 1, "first tick alerts");
  r = healTick({ board: bClaimed, heal: r.heal, squads: SQUADS, outcomes: [], tick: 4 });
  eq(r.newIncidents.length, 0, "second tick does not re-alert");
});

for (const cat of ["TRIBUNAL_LEGAL", "REALLIFE_CALENDAR", "STATE_ARCH"] as Category[]) {
  check("APEX veto applies to " + cat, () => {
    const b = boardWith(cat, "X-" + cat, null, "FLAGGED_APEX");
    const bClaimed: BoardState = { ...b, tasks: b.tasks.map((t) => ({ ...t, status: "CLAIMED" as const, squad: "T2", claimedBy: ["b1", "b2"] })) };
    const h = applyOutcomes(bClaimed, emptyHealState(), [1, 2, 3].map((t) => ({ taskId: "X-" + cat, tick: t, ok: false })));
    const r = healTick({ board: bClaimed, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
    eq(r.newIncidents[0].action, "APEX_ALERT", "alert, not reset");
    eq(r.board.tasks[0].squad, "T2", "not reassigned");
  });
}

check("isApexLocked: APEX categories are locked, routine categories are not", () => {
  const mk = (c: Category) => ({ id: "t", title: "t", phase: "OPS", category: c, source: "POKE" as const, priority: "NORMAL" as const, scope: scopeFor(c), status: "CLAIMED" as const, claimedBy: [], squad: "T1", createdTick: 0, dependsOn: [] });
  ok(isApexLocked(mk("DECREE")), "DECREE locked");
  ok(isApexLocked(mk("TRIBUNAL_LEGAL")), "TRIBUNAL locked");
  ok(isApexLocked(mk("REALLIFE_CALENDAR")), "CALENDAR locked");
  ok(isApexLocked(mk("STATE_ARCH")), "STATE_ARCH locked");
  ok(!isApexLocked(mk("ROUTINE_DEV")), "ROUTINE not locked");
  ok(!isApexLocked(mk("EXT_TOOLS")), "EXT_TOOLS not locked");
});

check("no fallback route exists: a squad with no alternate gets a soft reset", () => {
  const b = boardWith("ROUTINE_DEV", "R7", "T1", "CLAIMED");
  const h = applyOutcomes(b, emptyHealState(), [1, 2, 3].map((t) => ({ taskId: "R7", tick: t, ok: false })));
  const r = healTick({ board: b, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(r.newIncidents[0].action, "SOFT_RESET", "T1 has no fallback, so reset");
});

check("stale outcomes for unknown tasks are ignored, not thrown", () => {
  const b = boardWith("ROUTINE_DEV", "R8", "T1", "CLAIMED");
  const h = applyOutcomes(b, emptyHealState(), [{ taskId: "GHOST", tick: 1, ok: false }]);
  eq(Object.keys(h.health).length, 0, "no health record for unknown task");
});

check("incident ids are sequential and the heal ledger is append-only", () => {
  const b = boardWith("ROUTINE_DEV", "R9", "T2", "CLAIMED");
  const h = applyOutcomes(b, emptyHealState(), [1, 2, 3].map((t) => ({ taskId: "R9", tick: t, ok: false })));
  const r = healTick({ board: b, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(r.heal.incidents.length, 1, "one entry");
  eq(r.heal.incidents[0].id, "HEAL-1", "id");
  eq(r.heal.seq, 1, "seq");
});

check("healed board stays valid under the board validator", () => {
  const b = boardWith("ROUTINE_DEV", "R10", "T2", "CLAIMED");
  const h = applyOutcomes(b, emptyHealState(), [1, 2, 3].map((t) => ({ taskId: "R10", tick: t, ok: false })));
  const r = healTick({ board: b, heal: h, squads: SQUADS, outcomes: [], tick: 3 });
  eq(validateBoard(r.board).length, 0, "no validation errors");
});

check("default config uses timeout 3 and max failures 3", () => {
  const c = defaultConfig();
  eq(c.timeoutTicks, 3, "timeout");
  eq(c.maxFailures, 3, "max failures");
  eq(c.fallback["T2"], "T6", "T2 falls back to T6");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "SELF HEAL TESTS PASSED (" + results.length + ")" : "SELF HEAL TESTS FAILED: " + failed);
