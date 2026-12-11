// Tests for the in-heartbeat board migration. Run: js-exec /workspace/user/cc/board/heartbeat_migrate_test.ts
import { mergeSeed, resolveBoard, isCurrent, EXPECTED_TASKS, type SeedRow } from "./heartbeat_migrate.ts";
import { emptyBoard, addTask, claim, start, submitReview, complete, scopeFor, validateBoard, type BoardState, type Category } from "./bulletin_board.ts";
import { BOARD_SEED } from "./seed_data.ts";
import { loadSeed } from "./load_seed.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }
function ok(c: boolean, msg: string) { if (!c) throw new Error(msg); }
const SEED = BOARD_SEED.tasks as SeedRow[];

// A live board as it exists today: the old 35-task seed, with a mix of states.
function oldLiveBoard(): BoardState {
  const old = BOARD_SEED.tasks.filter((t) => ["P1-01","P1-02","P2-01","P2-02","P2-03","WRK-01","WRK-02","HB-01","BUD-01","ARC-01"].includes(t.id) || !t.id.startsWith("NXA") && !["TRS-01","CPI-01","VGR-01","CHS-01","CDX-01","TLN-01"].includes(t.id));
  let b = emptyBoard();
  for (const t of old) b = addTask(b, { id: t.id, title: t.title, phase: t.phase, category: t.category, source: t.source, priority: t.priority, scope: scopeFor(t.category), createdTick: 1, dependsOn: t.dependsOn });
  return b;
}

check("seed has the expected 89 tasks including all new wishlist ids", () => {
  eq(SEED.length, EXPECTED_TASKS, "seed size");
  for (const id of ["NXA-01","NXA-02","NXA-03","NXA-04","NXA-05","TRS-01","CPI-01","VGR-01","CHS-01","CDX-01","TLN-01"]) ok(SEED.some((t) => t.id === id), id + " in seed");
});

check("missing board: resolveBoard seeds all 89 tasks fresh", () => {
  const r = resolveBoard(undefined, SEED, () => loadSeed(BOARD_SEED));
  eq(r.board.tasks.length, 89, "89 tasks");
  eq(r.note, "seeded fresh", "note");
  eq(validateBoard(r.board).length, 0, "valid");
});

check("empty board (zero tasks): treated as a fresh seed, not a merge", () => {
  const r = resolveBoard(emptyBoard(), SEED, () => loadSeed(BOARD_SEED));
  eq(r.board.tasks.length, 89, "89 tasks");
});

check("old 35-task live board: merge adds exactly the 11 new tasks", () => {
  const live = oldLiveBoard();
  const before = live.tasks.length;
  const r = resolveBoard(live, SEED, () => loadSeed(BOARD_SEED));
  eq(r.board.tasks.length, 89, "89 after merge");
  eq(r.added.length, 89 - before, "added count");
  for (const id of ["NXA-01","NXA-02","NXA-03","NXA-04","NXA-05","TRS-01","CPI-01","VGR-01","CHS-01","CDX-01","TLN-01"]) ok(r.added.indexOf(id) !== -1, id + " added");
});

check("merge never changes an existing task's status, squad or claims", () => {
  let live = oldLiveBoard();
  // Task under test: P2-02 is ROUTINE_DEV and depends on P2-01 (CONSTITUTIONAL). Use a routine task with no unmet dependency instead.
  const target = "P1-02";
  live = claim(live, target, "T2", ["b1", "b2"]);
  live = start(live, target, "b1");
  const before = live.tasks.find((t) => t.id === target)!;
  const r = resolveBoard(live, SEED, () => loadSeed(BOARD_SEED));
  const after = r.board.tasks.find((t) => t.id === target)!;
  eq(after.status, "IN_PROGRESS", "status kept");
  eq(after.squad, before.squad, "squad kept");
  eq(after.claimedBy.join(","), "b1,b2", "claims kept");
});

check("merge keeps the existing log intact and does not reorder it", () => {
  let live = oldLiveBoard();
  live = claim(live, "P1-02", "T1", ["a1"]);
  const logBefore = JSON.stringify(live.log);
  const r = resolveBoard(live, SEED, () => loadSeed(BOARD_SEED));
  eq(JSON.stringify(r.board.log.slice(0, live.log.length)), logBefore, "prior log rows unchanged");
});

check("merge keeps the stored tick and version", () => {
  const live = { ...oldLiveBoard(), tick: 42, version: 1 };
  const r = resolveBoard(live, SEED, () => loadSeed(BOARD_SEED));
  eq(r.board.tick, 42, "tick kept");
  eq(r.board.version, 1, "version kept");
});

check("added tasks are OPEN, or FLAGGED_APEX when APEX-locked", () => {
  const r = resolveBoard(oldLiveBoard(), SEED, () => loadSeed(BOARD_SEED));
  eq(r.board.tasks.find((t) => t.id === "NXA-02")!.status, "OPEN", "routine OPEN");
  eq(r.board.tasks.find((t) => t.id === "CDX-01")!.status, "FLAGGED_APEX", "APEX flagged");
});

check("added tasks carry the category and derived scope from the seed", () => {
  const r = resolveBoard(oldLiveBoard(), SEED, () => loadSeed(BOARD_SEED));
  const cdx = r.board.tasks.find((t) => t.id === "CDX-01")!;
  eq(cdx.category, "DECREE", "category"); eq(cdx.scope, "CONSTITUTIONAL", "scope");
});

check("second run is idempotent: no changes once current", () => {
  const first = resolveBoard(oldLiveBoard(), SEED, () => loadSeed(BOARD_SEED));
  const second = resolveBoard(first.board, SEED, () => loadSeed(BOARD_SEED));
  eq(second.note, "current", "current");
  eq(second.added.length, 0, "nothing added");
  eq(second.board.tasks.length, 89, "still 89");
});

check("isCurrent: false for a short board, true for the full seed", () => {
  ok(!isCurrent(oldLiveBoard(), SEED), "old board not current");
  ok(isCurrent(resolveBoard(oldLiveBoard(), SEED, () => loadSeed(BOARD_SEED)).board, SEED), "merged board current");
});

check("uncategorised live task that the id map does not know is refused, not altered", () => {
  let live = oldLiveBoard();
  // Simulate a live task with no category and an unknown id.
  const bad = { ...live, tasks: live.tasks.concat([{ id: "MYSTERY-9", title: "x", phase: "OPS", category: undefined as unknown as Category, source: "POKE", priority: "NORMAL", scope: "ROUTINE", status: "OPEN", claimedBy: [], squad: null, createdTick: 1, dependsOn: [] } as never]) };
  const r = resolveBoard(bad, SEED, () => loadSeed(BOARD_SEED));
  eq(r.note.indexOf("refused") === 0 ? "refused" : "ok", "refused", "refused");
  eq(r.board.tasks.length, bad.tasks.length, "board returned unchanged");
});

check("refused board is returned as the same object, so nothing is written over it", () => {
  const bad = { ...oldLiveBoard(), tasks: oldLiveBoard().tasks.concat([{ id: "ZZ-1", title: "x", phase: "OPS", category: undefined as unknown as Category, source: "POKE", priority: "NORMAL", scope: "ROUTINE", status: "OPEN", claimedBy: [], squad: null, createdTick: 1, dependsOn: [] } as never]) };
  const r = resolveBoard(bad, SEED, () => loadSeed(BOARD_SEED));
  ok(r.board === bad, "same reference");
});

check("mergeSeed does not mutate its input", () => {
  const live = oldLiveBoard();
  const snap = JSON.stringify(live);
  mergeSeed(live, SEED);
  eq(JSON.stringify(live), snap, "input unchanged");
});

check("merged board passes the board validator", () => {
  const r = resolveBoard(oldLiveBoard(), SEED, () => loadSeed(BOARD_SEED));
  eq(validateBoard(r.board).length, 0, "no validation errors");
});

check("a board with tasks but no version is kept, not replaced by an empty one", () => {
  const live = oldLiveBoard();
  const { version: _v, ...noVersion } = live as BoardState & { version?: number };
  const r = resolveBoard(noVersion as BoardState, SEED, () => loadSeed(BOARD_SEED));
  ok(r.board.tasks.length >= 35, "existing tasks kept");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "HEARTBEAT MIGRATE TESTS PASSED (" + results.length + ")" : "HEARTBEAT MIGRATE TESTS FAILED: " + failed);
