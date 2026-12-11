// Pure in-heartbeat board migration. Non-destructive: keeps every existing task's status, claims, squad and log, and adds seed tasks whose id is missing.
// Live tasks are never re-categorised here. A live task without a category keeps its id-map category only when the map knows it, otherwise it is left as is and reported.
import { addTask, scopeFor, validateBoard, type BoardState, type BoardTask, type Category } from "./bulletin_board.ts";
import { CATEGORY_BY_ID } from "./migrate_core.ts";

export const HEARTBEAT_MIGRATION_TAG = "board-v4-46-tasks";
export const EXPECTED_TASKS = 89;

export interface SeedRow { id: string; title: string; phase: string; category: Category; source: BoardTask["source"]; priority: BoardTask["priority"]; dependsOn: string[]; }
export interface MigrateResult { board: BoardState; added: string[]; kept: number; uncategorised: string[]; changed: boolean; }

// True when the live board is already at the target shape and needs no work.
export function isCurrent(b: BoardState | undefined, seed: SeedRow[]): boolean {
  if (!b || !Array.isArray(b.tasks)) return false;
  if (b.tasks.length < seed.length) return false;
  const ids = new Set(b.tasks.map((t) => t.id));
  return seed.every((s) => ids.has(s.id)) && b.tasks.every((t) => (t as Partial<BoardTask>).category !== undefined);
}

// Pure. Returns a new board. Never removes or changes an existing task's status, squad, claims or log.
export function mergeSeed(live: BoardState, seed: SeedRow[]): MigrateResult {
  const uncategorised: string[] = [];
  // Only fill a missing category from the id map. Status and claims are untouched.
  const tasks = live.tasks.map((t) => {
    const cat = (t as Partial<BoardTask>).category ?? CATEGORY_BY_ID[t.id];
    if (!cat) { uncategorised.push(t.id); return t; }
    if ((t as Partial<BoardTask>).category !== undefined) return t;
    return { ...t, category: cat, scope: scopeFor(cat) };
  });
  let board: BoardState = { ...live, tasks };
  const added: string[] = [];
  for (const s of seed) {
    if (board.tasks.some((x) => x.id === s.id)) continue;
    board = addTask(board, { id: s.id, title: s.title, phase: s.phase, category: s.category, source: s.source, priority: s.priority, scope: scopeFor(s.category), createdTick: board.tick, dependsOn: s.dependsOn });
    added.push(s.id);
  }
  const changed = added.length > 0 || tasks.some((t, i) => t !== live.tasks[i]);
  return { board, added, kept: live.tasks.length, uncategorised, changed };
}

// Returns the board the heartbeat should carry. Pure.
// Missing or malformed state is seeded whole. A valid board is merged. A board with an uncategorised task is refused, so no status is silently altered.
export function resolveBoard(prev: BoardState | undefined, seed: SeedRow[], seedFresh: () => BoardState): { board: BoardState; added: string[]; note: string } {
  if (!prev || !Array.isArray(prev.tasks) || !Array.isArray(prev.log)) {
    const b = seedFresh();
    return { board: b, added: b.tasks.map((t) => t.id), note: "seeded fresh" };
  }
  if (isCurrent(prev, seed)) return { board: prev, added: [], note: "current" };
  const r = mergeSeed(prev, seed);
  if (r.uncategorised.length) {
    return { board: prev, added: [], note: "refused: uncategorised live tasks " + r.uncategorised.join(",") };
  }
  const errs = validateBoard(r.board);
  if (errs.length) return { board: prev, added: [], note: "refused: merged board invalid: " + errs.join("; ") };
  return { board: r.board, added: r.added, note: "merged " + r.added.length + " new task(s)" };
}
