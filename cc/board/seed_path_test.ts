// Tests the empty-store seed path and the 46-task seed without touching platform state. Run: js-exec /workspace/user/cc/board/seed_path_test.ts
import { seedFromV3 } from "./seed_core.ts";
import { validateBoard, countByCategory, ALL_CATEGORIES } from "./bulletin_board.ts";
import { BOARD_SEED } from "./seed_data.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }

const b = seedFromV3();
check("seed from v3 yields 89 tasks", () => eq(b.tasks.length, 89, "task count"));
check("seeded board validates", () => eq(validateBoard(b).length, 0, "validation errors"));
check("all 23 categories populated", () => {
  const c = countByCategory(b);
  eq(ALL_CATEGORIES.length, 23, "category count");
  for (const cat of ALL_CATEGORIES) if (c[cat] < 1) throw new Error("empty " + cat);
});
check("seeded tasks start OPEN or FLAGGED_APEX by permission", () => {
  for (const t of b.tasks) {
    const want = t.scope === "CONSTITUTIONAL" ? "FLAGGED_APEX" : "OPEN";
    if (t.status !== want) throw new Error(t.id + " is " + t.status);
  }
});
check("seed source matches the 89 task file", () => eq(BOARD_SEED.tasks.length, 89, "seed file tasks"));

for (const r of results) console.log(r);
console.log(failed === 0 ? "SEED PATH TESTS PASSED (" + results.length + ")" : "SEED PATH TESTS FAILED: " + failed);
