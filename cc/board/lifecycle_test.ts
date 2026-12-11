// OPEN -> DONE lifecycle and illegal transition checks. Run: js-exec /workspace/user/cc/board/lifecycle_test.ts
import { emptyBoard, addTask, claim, start, submitReview, complete, canMove, scopeFor, validateBoard } from "./bulletin_board.ts";
const results: string[] = []; let failed = 0;
function check(name: string, fn: () => void) { try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }
function throws(fn: () => unknown, m: string) { let t = false; try { fn(); } catch (e) { t = true; } if (!t) throw new Error(m + " should throw"); }

function base() {
  let b = addTask(emptyBoard(), { id: "A", title: "a", phase: "OPS", category: "ROUTINE_DEV", source: "POKE", priority: "NORMAL", scope: scopeFor("ROUTINE_DEV"), createdTick: 1, dependsOn: [] });
  return b;
}
check("full path OPEN -> CLAIMED -> IN_PROGRESS -> REVIEW -> DONE", () => {
  let b = base();
  eq(b.tasks[0].status, "OPEN", "start");
  b = claim(b, "A", "T1", ["CIT-001"]); eq(b.tasks[0].status, "CLAIMED", "claimed");
  b = start(b, "A", "T1"); eq(b.tasks[0].status, "IN_PROGRESS", "started");
  b = submitReview(b, "A", "T1"); eq(b.tasks[0].status, "REVIEW", "review");
  b = complete(b, "A", "T3"); eq(b.tasks[0].status, "DONE", "done");
  eq(validateBoard(b).length, 0, "board valid after DONE");
});
check("OPEN cannot jump straight to DONE", () => eq(canMove("OPEN", "DONE"), false, "canMove"));
check("claiming squad cannot review its own task to DONE", () => {
  let b = claim(base(), "A", "T1", ["CIT-001"]); b = start(b, "A", "T1"); b = submitReview(b, "A", "T1");
  throws(() => complete(b, "A", "CIT-001"), "self review");
});
check("DONE is terminal", () => eq(canMove("DONE", "OPEN"), false, "canMove"));
check("claim of a task with an open dependency is rejected", () => {
  let b = addTask(base(), { id: "B", title: "b", phase: "OPS", category: "ROUTINE_DEV", source: "POKE", priority: "NORMAL", scope: "ROUTINE", createdTick: 2, dependsOn: ["A"] });
  throws(() => claim(b, "B", "T1", ["CIT-001"]), "dependency not done");
});
for (const r of results) console.log(r);
console.log(failed === 0 ? "LIFECYCLE TESTS PASSED (" + results.length + ")" : "LIFECYCLE TESTS FAILED: " + failed);
