// Tests for catalog_loader.ts. Run: js-exec /workspace/user/cc/tasks/catalog_loader_test.ts
import { mergeCatalogs, readSubCatalogs, loadMergedCatalog, type CatalogTask } from "./catalog_loader.ts";
const fs = require("fs");
const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); }
const mk = (id: string, category = "CYBER_DEFENSE", dependsOn: string[] = [], title = "t " + id): CatalogTask => ({ id, title, phase: "OPS", category, source: "POKE", priority: "NORMAL", dependsOn });
const CATS = ["CYBER_DEFENSE", "BLACK_MARKET", "ROUTINE_DEV"];

check("merge keeps base tasks first and adds sub-catalog tasks", () => {
  const r = mergeCatalogs({ tasks: [mk("A-1", "ROUTINE_DEV")] }, [{ file: "cyber.json", cat: { category: "CYBER_DEFENSE", tasks: [mk("CYB-01")] } }], CATS);
  eq(r.tasks.map(t => t.id), ["A-1", "CYB-01"], "order");
  eq(r.errors, [], "errors");
});
check("identical duplicate is counted as already present, not an error", () => {
  const r = mergeCatalogs({ tasks: [mk("X-1")] }, [{ file: "a.json", cat: { tasks: [mk("X-1")] } }], CATS);
  eq(r.tasks.length, 1, "count");
  eq(r.errors, [], "no error");
  eq(r.alreadyPresent.length, 1, "already present");
});
check("duplicate id with different content is a conflict and the first copy is kept", () => {
  const r = mergeCatalogs({ tasks: [mk("X-1", "CYBER_DEFENSE", [], "one")] }, [{ file: "a.json", cat: { tasks: [mk("X-1", "CYBER_DEFENSE", [], "two")] } }], CATS);
  eq(r.tasks.length, 1, "count");
  eq(r.tasks[0].title, "one", "first kept");
  eq(r.errors.length, 1, "conflict reported");
});
check("sub-catalog category must match its declared category", () => {
  const r = mergeCatalogs({ tasks: [] }, [{ file: "b.json", cat: { category: "BLACK_MARKET", tasks: [mk("CYB-09", "CYBER_DEFENSE")] } }], CATS);
  eq(r.errors.length, 1, "mismatch reported");
});
check("unknown category and unknown dependency are reported", () => {
  const r = mergeCatalogs({ tasks: [mk("Q-1", "NOPE", ["MISSING"])] }, [], CATS);
  eq(r.errors.length, 2, "two errors");
});
check("sub-catalog files merge in sorted order regardless of input order", () => {
  const r = mergeCatalogs({ tasks: [] }, [
    { file: "z.json", cat: { tasks: [mk("Z-1")] } },
    { file: "a.json", cat: { tasks: [mk("A-1")] } },
  ], CATS);
  eq(r.tasks.map(t => t.id), ["A-1", "Z-1"], "sorted");
});
check("readSubCatalogs returns every catalog file with three tasks each", () => {
  const files = readSubCatalogs();
  eq(files.length, 10, "ten sub-catalogs");
  eq(files.every(f => f.cat.tasks.length === 3), true, "three tasks each");
});
check("live merge yields 76 unique tasks with 30 already present and no errors", () => {
  const r = loadMergedCatalog();
  eq(r.tasks.length, 76, "unique tasks");
  eq(r.alreadyPresent.length, 30, "already present");
  eq(r.errors, [], "no errors");
});
check("every catalog file is under the 30KB limit", () => {
  for (const f of fs.readdirSync("/workspace/user/cc/tasks/catalogs")) {
    if (fs.statSync("/workspace/user/cc/tasks/catalogs/" + f).size >= 30 * 1024) throw new Error(f + " over 30KB");
  }
});
console.log(results.join("\n"));
console.log(failed === 0 ? "CATALOG LOADER TESTS PASSED (" + results.length + ")" : "CATALOG LOADER TESTS FAILED: " + failed);
