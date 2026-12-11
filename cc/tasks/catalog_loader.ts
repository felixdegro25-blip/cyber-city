// Merges the base board seed with per-category sub-catalogs in tasks/catalogs/. Pure merge; readSubCatalogs() and loadMergedCatalog() are the only I/O.
// Run tests: js-exec /workspace/user/cc/tasks/catalog_loader_test.ts
const fs = require("fs");

export interface CatalogTask { id: string; title: string; phase: string; category: string; source: string; priority: string; scope?: string; dependsOn: string[]; note?: string; }
export interface SubCatalog { version?: number; category?: string; source?: string; tasks: CatalogTask[]; }
export interface MergedCatalog { version: number; tasks: CatalogTask[]; errors: string[]; alreadyPresent: string[]; }

export const TASKS_DIR = "/workspace/user/cc/tasks";
export const CATALOGS_DIR = TASKS_DIR + "/catalogs";

// Pure: base seed tasks first, then sub-catalogs in sorted file order.
// A repeated id with the same title and category is counted as alreadyPresent (not an error).
// A repeated id with different content is a conflict error and the first copy is kept.
export function mergeCatalogs(base: { tasks: CatalogTask[] }, subs: { file: string; cat: SubCatalog }[], knownCategories: string[]): MergedCatalog {
  const errors: string[] = [];
  const alreadyPresent: string[] = [];
  const tasks: CatalogTask[] = [];
  const origin = new Map<string, string>();
  const add = (t: CatalogTask, from: string) => {
    const prev = tasks.find(x => x.id === t.id);
    if (prev) {
      if (prev.title === t.title && prev.category === t.category) alreadyPresent.push(t.id + " (" + from + ")");
      else errors.push("conflict on " + t.id + " in " + from + " (first in " + origin.get(t.id) + ")");
      return;
    }
    origin.set(t.id, from);
    tasks.push(t);
  };
  for (const t of base.tasks) add(t, "base");
  const sorted = [...subs].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  for (const s of sorted) {
    for (const t of s.cat.tasks) {
      if (s.cat.category && t.category !== s.cat.category) errors.push(t.id + " category " + t.category + " does not match file " + s.file);
      add(t, s.file);
    }
  }
  for (const t of tasks) {
    if (!knownCategories.includes(t.category)) errors.push(t.id + " unknown category " + t.category);
    for (const d of t.dependsOn) if (!origin.has(d)) errors.push(t.id + " depends on unknown " + d);
  }
  return { version: 4, tasks, errors, alreadyPresent };
}

// I/O: every *.json in tasks/catalogs/ (sorted). Returns [] if the directory is missing.
export function readSubCatalogs(dir: string = CATALOGS_DIR): { file: string; cat: SubCatalog }[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f: string) => f.endsWith(".json")).sort().map((f: string) => ({
    file: f,
    cat: JSON.parse(fs.readFileSync(dir + "/" + f, "utf8")) as SubCatalog,
  }));
}

export function loadMergedCatalog(): MergedCatalog {
  const base = JSON.parse(fs.readFileSync(TASKS_DIR + "/bulletin_board_seed.json", "utf8"));
  return mergeCatalogs(base, readSubCatalogs(), Object.keys(base.categories || {}));
}
