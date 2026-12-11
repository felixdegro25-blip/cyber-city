// Pure migration logic for the live board: maps every existing task to its category and adds new seed tasks. Idempotent. No platform imports.
import { addTask, scopeFor, validateBoard, emptyBoard, type BoardState, type BoardTask, type Category } from "./bulletin_board.ts";
import { BOARD_SEED } from "./seed_data.ts";

export const MIGRATION_TAG = "board-v3-12-categories";

// Live task id -> category. Matches the category map used for the seed.
export const CATEGORY_BY_ID: Record<string, Category> = {
  "P1-01": "DECREE", "P1-02": "ROUTINE_DEV", "P2-01": "DECREE", "P2-02": "ROUTINE_DEV", "P2-03": "AUDIT",
  "P3-01": "ROUTINE_DEV", "P4-01": "ROUTINE_DEV", "P5-01": "BUDGET", "P6-01": "HEARTBEAT", "P7-01": "ROUTINE_DEV",
  "P8-01": "DECREE", "P9-01": "AUDIT", "P10-01": "DECREE", "ASMC-01": "DECREE",
  "WRK-01": "DISTRICT", "WRK-02": "BUDGET", "DIST-01": "DISTRICT", "PR-02": "AUDIT",
};

// Pure: returns a migrated board. Existing tasks keep their status, claims and log. Missing categories are filled from CATEGORY_BY_ID.
export function migrateBoard(live: BoardState, seedTasks: { id: string; title: string; phase: string; category: Category; source: BoardTask["source"]; priority: BoardTask["priority"]; dependsOn: string[] }[]): { board: BoardState; mapped: number; added: number; unmapped: string[] } {
  const unmapped: string[] = [];
  let mapped = 0;
  const tasks = live.tasks.map((t) => {
    const cat = (t as Partial<BoardTask>).category ?? CATEGORY_BY_ID[t.id];
    if (!cat) { unmapped.push(t.id); return t; }
    if ((t as Partial<BoardTask>).category === undefined) mapped++;
    const scope = scopeFor(cat);
    // Keep the live status and claims. Only correct the scope to match the category. An APEX-locked item still OPEN is re-flagged, since agents may not claim it.
    const status = scope === "CONSTITUTIONAL" && t.status === "OPEN" ? "FLAGGED_APEX" : t.status;
    return { ...t, category: cat, scope, status };
  });
  let board: BoardState = { ...live, tasks };
  let added = 0;
  for (const s of seedTasks) {
    if (board.tasks.some((x) => x.id === s.id)) continue;
    board = addTask(board, { id: s.id, title: s.title, phase: s.phase, category: s.category, source: s.source, priority: s.priority, scope: scopeFor(s.category), createdTick: board.tick, dependsOn: s.dependsOn });
    added++;
  }
  return { board, mapped, added, unmapped };
}

