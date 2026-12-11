// Tests for the Academy gate in task auto-assign. Run: js-exec /workspace/user/cc/autonomy/academy_gate_test.ts
import { autoAssign, certifiedSquads, type SquadSpec } from "./task_auto_assign.ts";
import { emptyBoard, addTask, scopeFor, type BoardState, type Category } from "../board/bulletin_board.ts";
import { emptyAcademy, takeExam, EXAM_PASS_SCORE, CERT_VALID_TICKS } from "../city/academy_exam.ts";

const results: string[] = []; let failed = 0;
function check(name: string, fn: () => void) { try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }

const SQUADS: SquadSpec[] = [{ name: "T1", members: ["CIT-001", "CIT-002"], specializations: ["ROUTINE_DEV"] }];
function boardWith(cat: Category): BoardState {
  return addTask(emptyBoard(), { id: "T-1", title: "t", phase: "OPS", category: cat, source: "POKE", priority: "NORMAL", scope: scopeFor(cat), createdTick: 1, dependsOn: [] });
}
const noLoad = [{ name: "T1", queued: 0, inProgress: 0 }];
const passed = (id: string, cat: string, tick: number) => takeExam(emptyAcademy(), id, cat, tick, EXAM_PASS_SCORE);

check("uncertified squad gets no assignment and a skip reason pointing to the exam", () => {
  const r = autoAssign({ board: boardWith("ROUTINE_DEV"), squads: SQUADS, loads: noLoad, tick: 5, academy: emptyAcademy() });
  eq(r.assigned.length, 0, "assigned count");
  eq(r.skipped.length, 1, "skipped count");
  eq(r.skipped[0].reason.indexOf("Academy exam required") !== -1, true, "reason");
});

check("certified member is assigned and only certified members are put on the claim", () => {
  const ac = passed("CIT-002", "ROUTINE_DEV", 5);
  const r = autoAssign({ board: boardWith("ROUTINE_DEV"), squads: SQUADS, loads: noLoad, tick: 6, academy: ac });
  eq(r.assigned.length, 1, "assigned count");
  const t = r.board.tasks.find((x) => x.id === "T-1")!;
  eq(t.claimedBy.length, 1, "claim size");
  eq(t.claimedBy[0], "CIT-002", "claimed member");
});

check("certification expires after 96 ticks and the task is not assigned", () => {
  const ac = passed("CIT-001", "ROUTINE_DEV", 5);
  const r = autoAssign({ board: boardWith("ROUTINE_DEV"), squads: [SQUADS[0]], loads: noLoad, tick: 5 + CERT_VALID_TICKS, academy: ac });
  eq(r.assigned.length, 0, "expired license must not assign");
});

check("certification is per category", () => {
  const ac = passed("CIT-001", "AUDIT", 5);
  const r = autoAssign({ board: boardWith("ROUTINE_DEV"), squads: [SQUADS[0]], loads: noLoad, tick: 6, academy: ac });
  eq(r.assigned.length, 0, "wrong category must not assign");
});

check("without an Academy state the behaviour is unchanged", () => {
  const r = autoAssign({ board: boardWith("ROUTINE_DEV"), squads: SQUADS, loads: noLoad, tick: 6 });
  eq(r.assigned.length, 1, "legacy assignment");
});

check("certifiedSquads does not mutate its input", () => {
  const before = JSON.stringify(SQUADS);
  certifiedSquads(SQUADS, emptyAcademy(), "ROUTINE_DEV", 1);
  eq(JSON.stringify(SQUADS), before, "input changed");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "ACADEMY GATE TESTS PASSED (" + results.length + ")" : "ACADEMY GATE TESTS FAILED: " + failed);
