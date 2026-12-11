// Simulation check: runs the board hook for several ticks and verifies claim, progress and gates. No live state is touched.
import { loadSeed } from "./load_seed.ts";
import { boardTick, type Squad } from "./heartbeat_hook.ts";
import { validateBoard } from "./bulletin_board.ts";
import { readFileSync } from "node:fs";
const seed = JSON.parse(readFileSync("/workspace/user/cc/tasks/bulletin_board_seed.json", "utf8"));
let s = loadSeed(seed);
const squads: Squad[] = [
  { name: "squad-alpha", members: ["torin-04", "nyx-05"] },
  { name: "squad-beta", members: ["kora-02", "cipher-03"] },
];
const fails: string[] = [];
for (let t = 1; t <= 12; t++) s = boardTick(s, squads, t);
const routine = s.tasks.filter((x) => x.scope === "ROUTINE");
const done = routine.filter((x) => x.status === "DONE").length;
const cons = s.tasks.filter((x) => x.scope === "CONSTITUTIONAL");
if (cons.some((x) => x.status !== "FLAGGED_APEX")) fails.push("constitutional task was touched by agents");
if (validateBoard(s).length) fails.push("board invalid: " + validateBoard(s).join(";"));
for (const t of s.tasks.filter((x) => x.status === "DONE")) {
  if (t.claimedBy.length === 0) fails.push("done without claim " + t.id);
}
console.log("routine", routine.length, "done", done, "constitutional still flagged", cons.filter((x) => x.status === "FLAGGED_APEX").length, "of", cons.length);
console.log(fails.length ? "FAIL: " + fails.join(" | ") : "BOARD SIM PASSED");
