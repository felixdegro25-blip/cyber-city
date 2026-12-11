// Regenerates board/seed_data.ts from the base seed plus sub-catalogs (via catalog_loader). Run: js-exec /workspace/user/cc/tasks/generate_seed.ts
const fs = require("fs");
import { loadMergedCatalog } from "./catalog_loader.ts";
const base = JSON.parse(fs.readFileSync("/workspace/user/cc/tasks/bulletin_board_seed.json", "utf8"));
const merged = loadMergedCatalog();
if (merged.errors.length) throw new Error("catalog errors: " + merged.errors.join("; "));
import { scopeFor } from "../board/bulletin_board.ts";
// Every task gets its scope from its category (same rule as the board), so a catalog entry can never miss it.
const tasksWithScope = merged.tasks.map((t) => ({ ...t, scope: (t as { scope?: string }).scope ?? scopeFor(t.category as never) }));
const out = { version: merged.version, source: base.source, categories: base.categories, tasks: tasksWithScope };
const body = "// Generated from tasks/bulletin_board_seed.json + tasks/catalogs/*.json via catalog_loader.ts (keep in sync).\nimport type { Seed } from \"./load_seed.ts\";\n\nexport const BOARD_SEED: Seed = " + JSON.stringify(out) + ";\n";
fs.writeFileSync("/workspace/user/cc/board/seed_data.ts", body);
console.log("seed tasks", merged.tasks.length, "already present", merged.alreadyPresent.length);
