// Pure seed-from-v3 logic, with no platform imports. The trigger wrapper migrate_live.ts uses the same rules.
import { addTask, emptyBoard, scopeFor, type BoardState } from "./bulletin_board.ts";
import { BOARD_SEED } from "./seed_data.ts";

export function seedFromV3(): BoardState {
  let b = emptyBoard();
  for (const s of BOARD_SEED.tasks) {
    b = addTask(b, { id: s.id, title: s.title, phase: s.phase, category: s.category, source: s.source, priority: s.priority, scope: scopeFor(s.category), createdTick: 0, dependsOn: s.dependsOn });
  }
  return b;
}
