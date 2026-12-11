// Tests for the live board migration (pure logic, no store writes). Run: js-exec /workspace/user/cc/board/migrate_test.ts
import { migrateBoard, CATEGORY_BY_ID } from "./migrate_core.ts";
import { emptyBoard, validateBoard, countByCategory, ALL_CATEGORIES, type BoardState, type BoardTask } from "./bulletin_board.ts";
import { BOARD_SEED } from "./seed_data.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }

// A legacy 18-task board in the shape it has today (no category field).
const legacyIds = Object.keys(CATEGORY_BY_ID);
function legacyBoard(): BoardState {
  let b = emptyBoard();
  for (const id of legacyIds) {
    const seedT = BOARD_SEED.tasks.find((t) => t.id === id);
    const scope = id === "PR-02" || id === "WRK-01" ? "CONSTITUTIONAL" : (seedT ? seedT.scope : "ROUTINE");
    const rec = { id, title: id, phase: "OPS", source: "POKE", priority: "NORMAL", scope, status: "OPEN", claimedBy: [], squad: null, createdTick: 0, dependsOn: [] };
    b = { ...b, tasks: b.tasks.concat([rec as unknown as BoardTask]) };
  }
  return b;
}

check("all legacy ids have a category mapping", () => {
  eq(legacyIds.length, 18, "legacy count");
});

check("every live task maps and nothing is left unmapped", () => {
  const r = migrateBoard(legacyBoard(), BOARD_SEED.tasks);
  eq(r.unmapped.length, 0, "unmapped");
  eq(r.mapped, 18, "mapped count");
});

check("migration adds the new seed tasks (35 total)", () => {
  const r = migrateBoard(legacyBoard(), BOARD_SEED.tasks);
  eq(r.board.tasks.length, BOARD_SEED.tasks.length, "total tasks");
  eq(r.added, BOARD_SEED.tasks.length - 18, "added count");
});

check("migrated board validates with no errors", () => {
  const r = migrateBoard(legacyBoard(), BOARD_SEED.tasks);
  eq(validateBoard(r.board).length, 0, "validation errors");
});

check("all 23 categories are populated after migration", () => {
  const r = migrateBoard(legacyBoard(), BOARD_SEED.tasks);
  const c = countByCategory(r.board);
  eq(ALL_CATEGORIES.length, 23, "category count");
  for (const cat of ALL_CATEGORIES) if (c[cat] < 1) throw new Error("empty category " + cat);
});

check("existing live status and log are preserved", () => {
  let b = legacyBoard();
  b = { ...b, tasks: b.tasks.map((t) => (t.id === "P6-01" ? { ...t, status: "CLAIMED", claimedBy: ["torin-04"], squad: "squad-alpha" } : t)) };
  const r = migrateBoard(b, BOARD_SEED.tasks);
  const p6 = r.board.tasks.find((t) => t.id === "P6-01");
  if (!p6) throw new Error("P6-01 lost");
  eq(p6.status, "CLAIMED", "status kept");
  eq(p6.claimedBy[0], "torin-04", "claim kept");
});

check("migration is idempotent: running twice adds nothing", () => {
  const once = migrateBoard(legacyBoard(), BOARD_SEED.tasks);
  const twice = migrateBoard(once.board, BOARD_SEED.tasks);
  eq(twice.added, 0, "second run adds");
  eq(twice.board.tasks.length, once.board.tasks.length, "task count stable");
});

check("decree and tribunal tasks are flagged, never open", () => {
  const r = migrateBoard(legacyBoard(), BOARD_SEED.tasks);
  for (const t of r.board.tasks) {
    if (t.category === "DECREE" || t.category === "TRIBUNAL_LEGAL" || t.category === "REALLIFE_CALENDAR" || t.category === "STATE_ARCH") {
      if (t.status !== "FLAGGED_APEX" && t.status !== "DONE") throw new Error(t.id + " is " + t.status);
    }
  }
});

check("an unknown legacy task is reported, not silently mapped", () => {
  let b = legacyBoard();
  b = { ...b, tasks: b.tasks.concat([{ ...b.tasks[0], id: "ZZ-99" }]) };
  const r = migrateBoard(b, BOARD_SEED.tasks);
  eq(r.unmapped.join(","), "ZZ-99", "unmapped report");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "MIGRATION TESTS PASSED (" + results.length + ")" : "MIGRATION TESTS FAILED: " + failed);
