// Trigger wrapper for the live board. Preserves a valid existing board (migrating its categories); if none exists, seeds seed v3 (35 tasks, 12 categories).
import { readState, writeState } from "/poke/automation-runtime.ts";
import { validateBoard, emptyBoard, type BoardState, type BoardTask } from "./bulletin_board.ts";
import { BOARD_SEED } from "./seed_data.ts";
import { migrateBoard, MIGRATION_TAG } from "./migrate_core.ts";
import { seedFromV3 } from "./seed_core.ts";

export function isBoard(v: unknown): v is { board: BoardState } {
  return !!v && typeof v === "object" && "board" in v && !!v.board && typeof v.board === "object" && "tasks" in v.board && Array.isArray(v.board.tasks) && "log" in v.board && Array.isArray(v.board.log) && "tick" in v.board && typeof v.board.tick === "number";
}

export async function automation() {
  const raw = readState();
  const hasBoard = isBoard(raw);
  // A valid live board is preserved: it is migrated (categories and new tasks added), never replaced.
  // Only when no board exists at all is the v3 seed used.
  const base: BoardState = hasBoard ? raw.board : seedFromV3();
  const already = base.tasks.length >= BOARD_SEED.tasks.length && base.tasks.every((t) => (t as Partial<BoardTask>).category !== undefined);
  if (hasBoard && already) return null;
  const r = hasBoard ? migrateBoard(base, BOARD_SEED.tasks) : { board: base, mapped: 0, added: base.tasks.length, unmapped: [] as string[] };
  if (r.unmapped.length) throw new Error("unmapped live tasks: " + r.unmapped.join(","));
  const errs = validateBoard(r.board);
  if (errs.length) throw new Error("board invalid: " + errs.join("; "));
  const prior = raw && typeof raw === "object" ? raw : {};
  writeState({ ...prior, board: r.board, boardMigration: MIGRATION_TAG });
  return (hasBoard ? "Board migrated" : "Board seeded from v3") + " to 12 categories. Mapped " + r.mapped + ", added " + r.added + ", total " + r.board.tasks.length + " tasks.";
}
