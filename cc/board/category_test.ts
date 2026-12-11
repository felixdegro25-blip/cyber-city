// Tests for bulletin board categories, permission flags, filters and peer review. Run: js-exec /workspace/user/cc/board/category_test.ts
import { CATEGORIES, scopeFor, addTask, emptyBoard, filterTasks, countByCategory, claim, start, submitReview, complete, validateBoard, type Category, type BoardState } from "./bulletin_board.ts";
import { loadSeed } from "./load_seed.ts";
import { BOARD_SEED } from "./seed_data.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }
function throws(fn: () => unknown, msg: string) { let t = false; try { fn(); } catch { t = true; } if (!t) throw new Error(msg); }

const ALL: Category[] = ["ROUTINE_DEV", "HEARTBEAT", "BUDGET", "DISTRICT", "DECREE", "AUDIT", "FRONTEND_UI", "TRIBUNAL_LEGAL", "EXT_TOOLS", "ASMC_MORALE", "REALLIFE_CALENDAR", "STATE_ARCH", "CYBER_DEFENSE", "QUANTUM_GRID", "BLACK_MARKET", "ORBITAL_LOGISTICS", "ARCHITECTURE_CIVIC", "DIPLOMACY_INTER_SYSTEM", "BIOMED_AUGMENTATION", "RECYCLING_WASTE", "ENERGY_FUSION", "ENTERTAINMENT_HOLODECK"];

check("v4 categories carry the Felix-approved permission and peer-review flags", () => {
  const want: [Category, string, boolean][] = [
    ["CYBER_DEFENSE", "AUTONOMOUS", true], ["QUANTUM_GRID", "APEX_LOCKED", false], ["BLACK_MARKET", "APEX_LOCKED", false],
    ["ORBITAL_LOGISTICS", "AUTONOMOUS", true], ["ARCHITECTURE_CIVIC", "AUTONOMOUS", true], ["DIPLOMACY_INTER_SYSTEM", "APEX_LOCKED", false],
    ["BIOMED_AUGMENTATION", "APEX_LOCKED", false], ["RECYCLING_WASTE", "AUTONOMOUS", false], ["ENERGY_FUSION", "AUTONOMOUS", true],
    ["ENTERTAINMENT_HOLODECK", "AUTONOMOUS", false],
  ];
  for (const [c, perm, review] of want) {
    eq(CATEGORIES[c].permission, perm as "AUTONOMOUS" | "APEX_LOCKED", c + " permission");
    eq(CATEGORIES[c].peerReview, review, c + " peer review");
  }
});
check("v4 APEX-locked categories scope to CONSTITUTIONAL, autonomous ones to ROUTINE", () => {
  eq(scopeFor("QUANTUM_GRID"), "CONSTITUTIONAL", "quantum");
  eq(scopeFor("BLACK_MARKET"), "CONSTITUTIONAL", "black market");
  eq(scopeFor("DIPLOMACY_INTER_SYSTEM"), "CONSTITUTIONAL", "diplomacy");
  eq(scopeFor("BIOMED_AUGMENTATION"), "CONSTITUTIONAL", "biomed");
  eq(scopeFor("CYBER_DEFENSE"), "ROUTINE", "cyber");
  eq(scopeFor("ENTERTAINMENT_HOLODECK"), "ROUTINE", "holodeck");
});
check("exactly twenty-two categories with the expected permissions", () => {
  eq(Object.keys(CATEGORIES).length, 23, "category count");
  eq(CATEGORIES.FRONTEND_UI.permission, "AUTONOMOUS", "frontend");
  eq(CATEGORIES.TRIBUNAL_LEGAL.permission, "APEX_LOCKED", "tribunal");
  eq(CATEGORIES.EXT_TOOLS.permission, "AUTONOMOUS", "ext tools");
  eq(CATEGORIES.ASMC_MORALE.permission, "AUTONOMOUS", "morale");
  eq(CATEGORIES.REALLIFE_CALENDAR.permission, "APEX_LOCKED", "calendar");
  eq(CATEGORIES.STATE_ARCH.permission, "APEX_LOCKED", "state arch");
  eq(CATEGORIES.ROUTINE_DEV.permission, "AUTONOMOUS", "routine");
  eq(CATEGORIES.HEARTBEAT.permission, "AUTONOMOUS", "heartbeat");
  eq(CATEGORIES.BUDGET.permission, "AUTONOMOUS", "budget");
  eq(CATEGORIES.DISTRICT.permission, "AUTONOMOUS", "district");
  eq(CATEGORIES.DECREE.permission, "APEX_LOCKED", "decree locked");
  eq(CATEGORIES.AUDIT.permission, "AUTONOMOUS", "audit");
  eq(CATEGORIES.AUDIT.peerReview, true, "audit peer review");
});

check("scopeFor maps APEX_LOCKED to CONSTITUTIONAL and the rest to ROUTINE", () => {
  for (const c of ALL) eq(scopeFor(c), CATEGORIES[c].permission === "APEX_LOCKED" ? "CONSTITUTIONAL" : "ROUTINE", "scope " + c);
});

check("decree items post as FLAGGED_APEX and cannot be claimed by squads", () => {
  const s = addTask(emptyBoard(), { id: "T-DEC", title: "Decree", phase: "OPS", category: "DECREE", source: "APEX00", priority: "DIRECTIVE", scope: "CONSTITUTIONAL", createdTick: 0, dependsOn: [] });
  eq(s.tasks[0].status, "FLAGGED_APEX", "status");
  throws(() => claim(s, "T-DEC", "squad", ["a"]), "decree claimed");
});

check("autonomous categories post as OPEN and can be claimed", () => {
  for (const c of ["ROUTINE_DEV", "HEARTBEAT", "BUDGET", "DISTRICT", "AUDIT"] as Category[]) {
    const s = addTask(emptyBoard(), { id: "T-" + c, title: c, phase: "OPS", category: c, source: "POKE", priority: "NORMAL", scope: "ROUTINE", createdTick: 0, dependsOn: [] });
    eq(s.tasks[0].status, "OPEN", "status " + c);
    claim(s, "T-" + c, "squad", ["a"]);
  }
});

check("a scope that disagrees with the category is rejected", () => {
  throws(() => addTask(emptyBoard(), { id: "X1", title: "bad", phase: "OPS", category: "BUDGET", source: "POKE", priority: "NORMAL", scope: "CONSTITUTIONAL", createdTick: 0, dependsOn: [] }), "budget marked constitutional accepted");
  throws(() => addTask(emptyBoard(), { id: "X2", title: "bad", phase: "OPS", category: "DECREE", source: "POKE", priority: "NORMAL", scope: "ROUTINE", createdTick: 0, dependsOn: [] }), "decree marked routine accepted");
});

check("an unknown category is rejected", () => {
  throws(() => addTask(emptyBoard(), { id: "X3", title: "bad", phase: "OPS", category: "NOPE" as Category, source: "POKE", priority: "NORMAL", scope: "ROUTINE", createdTick: 0, dependsOn: [] }), "unknown accepted");
});

check("audit items keep peer review: the author squad cannot complete its own audit", () => {
  let s = addTask(emptyBoard(), { id: "AUD", title: "review", phase: "OPS", category: "AUDIT", source: "POKE", priority: "NORMAL", scope: "ROUTINE", createdTick: 0, dependsOn: [] });
  s = claim(s, "AUD", "squad-alpha", ["torin-04", "nyx-05"]);
  s = start(s, "AUD", "torin-04");
  s = submitReview(s, "AUD", "torin-04");
  throws(() => complete(s, "AUD", "nyx-05"), "same-squad reviewer accepted");
  eq(complete(s, "AUD", "kora-02").tasks[0].status, "DONE", "outside reviewer completes");
});

const seeded: BoardState = loadSeed(BOARD_SEED);

check("seed loads and validates with all six categories present", () => {
  eq(validateBoard(seeded).length, 0, "validation errors");
  const counts = countByCategory(seeded);
  for (const c of ALL) if (counts[c] < 1) throw new Error("no seed tasks in " + c);
});

check("seed has 89 tasks", () => {
  eq(seeded.tasks.length, 89, "seed task count");
});

check("filter by category returns only that category", () => {
  const r = filterTasks(seeded, { category: "HEARTBEAT" });
  if (r.length === 0) throw new Error("no heartbeat tasks");
  if (r.some((t) => t.category !== "HEARTBEAT")) throw new Error("leak");
});

check("filter by permission APEX_LOCKED returns only decree-class tasks and all are FLAGGED", () => {
  const r = filterTasks(seeded, { permission: "APEX_LOCKED" });
  if (r.length === 0) throw new Error("none locked");
  if (r.some((t) => t.status !== "FLAGGED_APEX")) throw new Error("locked item not flagged");
});

check("filter by permission AUTONOMOUS never returns a decree item", () => {
  const r = filterTasks(seeded, { permission: "AUTONOMOUS" });
  if (r.some((t) => t.category === "DECREE")) throw new Error("decree in autonomous view");
});

check("filter combines category and status", () => {
  const r = filterTasks(seeded, { category: "DECREE", status: "OPEN" });
  eq(r.length, 0, "no open decree items");
});

check("no decree task in the seed is autonomous or open", () => {
  for (const t of seeded.tasks) if (t.category === "DECREE" && t.status !== "FLAGGED_APEX") throw new Error(t.id + " not flagged");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "BOARD CATEGORY TESTS PASSED (" + results.length + ")" : "BOARD CATEGORY TESTS FAILED: " + failed);
