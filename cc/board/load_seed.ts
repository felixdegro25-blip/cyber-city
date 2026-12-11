// Loads the board seed into a BoardState. Pure, no I/O. Caller reads the JSON.
import { addTask, emptyBoard, validateBoard, scopeFor, type BoardState, type Category, type Priority, type Scope, type Source } from "./bulletin_board.ts";

export interface SeedTask { id: string; title: string; phase: string; category: Category; source: Source; priority: Priority; scope: Scope; dependsOn: string[]; note?: string; }
export interface Seed { version: number; source?: string; categories?: Record<string, string>; tasks: SeedTask[]; }

export function loadSeed(seed: Seed): BoardState {
  let s: BoardState = emptyBoard();
  for (const t of seed.tasks) {
    // Scope is derived from the category so a seed can never post a mismatched permission.
    s = addTask(s, { id: t.id, title: t.title, phase: t.phase, category: t.category, source: t.source, priority: t.priority, scope: scopeFor(t.category), createdTick: 0, dependsOn: t.dependsOn });
  }
  const errs = validateBoard(s);
  if (errs.length) throw new Error("seed invalid: " + errs.join("; "));
  return s;
}
