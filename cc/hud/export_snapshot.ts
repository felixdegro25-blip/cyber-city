// Exports the HUD snapshot from the persisted Phase 1 state and Phase 3 queue. Output shape matches what index.html reads. Run: js-exec /workspace/user/cc/hud/export_snapshot.ts
import { writeFileSync, mkdirSync, existsSync } from "fs";
import { loadState } from "../state/store.ts";
import { runCycle } from "../productivity/engine.ts";
import { snapshot } from "../productivity/cpi.ts";
import * as Q from "../queue/queue.ts";
import { createWorkforce, summarize } from "../city/workforce.ts";
import { createLedger, verifyLedger, balanceOf } from "../city/economy.ts";
import { countByStatus } from "./counts.ts";

const STATE = "/workspace/user/cc/state/city.json";
const QUEUE = "/workspace/user/cc/queue/queue.json";
const OUT = "/workspace/user/cc/hud/live.json";

if (!existsSync(STATE)) throw new Error("state file missing: " + STATE + " (run hud/init_state.ts; refusing to export an empty snapshot)");
if (!existsSync(QUEUE)) throw new Error("queue file missing: " + QUEUE);

const city = loadState(STATE);
const queue = Q.loadQueue(QUEUE);
const cycle = runCycle(city);
const cpi = snapshot(cycle.state);

const squad = city.agents.map((a) => {
  const t = city.tasks.find((x) => x.assignee === a.id && x.status !== "DONE");
  return { id: a.id, name: a.name, role: a.role, district: a.district, task: t ? t.id : null, status: t ? t.status : "IDLE" };
});
const districts = cycle.report.health.map((h) => ({ district: h.district, citizens: h.agents, burnoutAlerts: h.burnoutAlerts, capacity: h.capacity, load: h.load }));

// D9 board and D4 ledger come from the heartbeat city state. The Phase 1 state has no city roster, so these are reported
// as absent (empty board, zero workers) rather than invented. They fill in once the heartbeat publishes its snapshot.
const d4 = createLedger();
const snap = {
  generatedAt: new Date().toISOString(),
  source: "phase1-state",
  tick: city.tick,
  squad,
  districts,
  kkh: { inHospital: 0 },
  cpi: { score: cpi.cpi, metrics: cpi.metrics },
  goals: cycle.report.goals,
  tasks: city.tasks,
  queue: { items: queue.items.map((i) => ({ id: i.id, status: i.status, stepStatus: i.stepStatus, priority: i.priority })), counts: countByStatus(queue.items) },
  workforce: { board: [], summary: summarize(createWorkforce([])) },
  d4Ledger: { integrity: verifyLedger(d4), mintDynamicsBalance: balanceOf(d4, "Mint Dynamics"), mintDynamicsWorkers: 0 },
};
mkdirSync("/workspace/user/cc/hud", { recursive: true });
writeFileSync(OUT, JSON.stringify(snap, null, 2));
console.log("snapshot written to hud/live.json: tick " + snap.tick + ", CPI " + snap.cpi.score + ", squad " + squad.length + ", districts " + districts.length);
