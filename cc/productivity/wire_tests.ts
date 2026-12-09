// Wiring tests: productivity cycle on files, replay safety, CPI ledger persistence, and queue integration. Run: js-exec /workspace/user/cc/productivity/wire_tests.ts
import { existsSync, unlinkSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { seedSquad } from "../state/seed.ts";
import { saveState, loadState } from "../state/store.ts";
import { validateState } from "../state/schema.ts";
import * as Q from "../queue/queue.ts";
import { runProductivityTickOnFiles, queueNewWork } from "./wire.ts";
import { loadLedger, saveLedger } from "./ledger_io.ts";
import { emptyLedger, validateLedger } from "./cpi.ts";
import { runIntegratedTick, STEPS } from "../integration/loop.ts";
import { runCycle } from "./engine.ts";

let pass = 0; let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}
function throwsAny(fn: () => unknown): boolean { try { fn(); return false; } catch (e) { return true; } }
const DIR = "/tmp/cc_productivity_wire";
mkdirSync(DIR, { recursive: true });
function clean(...ps: string[]) { for (const p of ps) { if (existsSync(p)) unlinkSync(p); if (existsSync(p + ".tmp")) unlinkSync(p + ".tmp"); } }

// ---- 1. Files: a productivity tick saves city, queue and ledger
{
  const C = DIR + "/city1.json", Qf = DIR + "/queue1.json", L = DIR + "/ledger1.json";
  clean(C, Qf, L);
  const s = seedSquad(); s.tick = 3;
  saveState(C, s); Q.saveQueue(Qf, Q.emptyQueue()); saveLedger(L, emptyLedger());
  const r = runProductivityTickOnFiles(C, Qf, L, "prod-1", 1000);
  check("file tick: applied on a fresh tickId", r.applied === true);
  const city = loadState(C);
  check("file tick: city state saved with the tickId", city.lastTickId === "prod-1");
  // Seed agents with real work (torin-04, nyx-05, cipher-03) are skipped; only the idle ones receive idle work.
  const busy = new Set(s.tasks.filter((x) => x.status !== "DONE" && x.assignee).map((x) => x.assignee as string));
  check("file tick: idle work assigned to exactly the idle agents", r.idleAssigned === s.agents.filter((a) => !busy.has(a.id)).length, r.idleAssigned + " vs idle " + s.agents.filter((a) => !busy.has(a.id)).length);
  const led = loadLedger(L);
  check("file tick: CPI snapshot recorded in the ledger", led.entries.length === 1 && led.entries[0].tick === 3, JSON.stringify(led.entries));
  check("file tick: ledger validates", validateLedger(led).length === 0);
  check("file tick: city state validates", validateState(city).length === 0);
  clean(C, Qf, L);
}

// ---- 2. Replay: same tickId changes nothing on disk
{
  const C = DIR + "/city2.json", Qf = DIR + "/queue2.json", L = DIR + "/ledger2.json";
  clean(C, Qf, L);
  saveState(C, seedSquad()); Q.saveQueue(Qf, Q.emptyQueue()); saveLedger(L, emptyLedger());
  runProductivityTickOnFiles(C, Qf, L, "prod-r", 1000);
  const cb = readFileSync(C, "utf8"), qb = readFileSync(Qf, "utf8"), lb = readFileSync(L, "utf8");
  const again = runProductivityTickOnFiles(C, Qf, L, "prod-r", 2000);
  check("replay: second run with the same tickId is not applied", again.applied === false);
  check("replay: city bytes unchanged", readFileSync(C, "utf8") === cb);
  check("replay: queue bytes unchanged", readFileSync(Qf, "utf8") === qb);
  check("replay: ledger bytes unchanged (no duplicate CPI entry)", readFileSync(L, "utf8") === lb);
  clean(C, Qf, L);
}

// ---- 3. Ledger stays monotonic across several productivity ticks
{
  const C = DIR + "/city3.json", Qf = DIR + "/queue3.json", L = DIR + "/ledger3.json";
  clean(C, Qf, L);
  const s = seedSquad(); s.tick = 1;
  saveState(C, s); Q.saveQueue(Qf, Q.emptyQueue()); saveLedger(L, emptyLedger());
  // Each cycle reports the city tick; advance the tick between cycles so each snapshot is recorded.
  for (let i = 0; i < 3; i++) {
    const cur = loadState(C);
    saveState(C, { ...cur, tick: cur.tick + 1 });
    runProductivityTickOnFiles(C, Qf, L, "mono-" + i, 1000 + i);
  }
  const led = loadLedger(L);
  check("ledger: three productivity ticks give three entries", led.entries.length === 3, String(led.entries.length));
  check("ledger: entries strictly increase in tick", led.entries.every((e, i) => i === 0 || e.tick > led.entries[i - 1].tick));
  clean(C, Qf, L);
}

// ---- 4. Queue integration: generated work reaches the integrated loop and completes
{
  // A bottleneck state produces an unblock task; it is queued and then leased and advanced by the integrated loop.
  const s = seedSquad();
  s.tasks = Array.from({ length: 4 }, (_, i) => ({ id: "T-Q" + i, projectId: "P-PHASE1", status: "QUEUED" as const, assignee: null }));
  const cycle = runCycle(s);
  check("queue: bottleneck cycle generates an unblock task", cycle.report.generated.some((g) => g.indexOf("T-UNBLOCK-") === 0));
  const q = queueNewWork(Q.emptyQueue(), cycle.report, cycle.state.tasks, 1000);
  const id = cycle.report.generated[0];
  check("queue: generated task is enqueued as a LEAD write step", q.items.some((i) => i.id === id && i.requiredRole === "LEAD" && i.stepStatus === "QUEUED"));
  check("queue: queueNewWork is idempotent for the same generated id", queueNewWork(q, cycle.report, cycle.state.tasks, 1000).items.length === q.items.length);
}
{
  // Idle tasks created by the cycle are ASSIGNED: the integrated loop must run them without error from that state.
  // An empty project leaves both DEVs idle, so the cycle must hand them idle work.
  const s = seedSquad();
  s.tasks = [];
  const cycle = runCycle(s);
  const idleDev = cycle.state.tasks.find((t) => t.id.indexOf("I-") === 0 && cycle.state.agents.find((a) => a.id === t.assignee)?.role === "DEV");
  check("loop compat: a DEV idle task exists in ASSIGNED state", !!idleDev && idleDev.status === "ASSIGNED");
  // The integrated loop expects a queue item for ASSIGNED work. Enqueue it the way the queue would, then run one tick.
  let q = Q.emptyQueue();
  q = Q.enqueue(q, { id: idleDev!.id, priority: "LOW", stepStatus: "ASSIGNED", requiredRole: "DEV", requiredScope: "tasks:build", requiredAgent: idleDev!.assignee }, 1000);
  const r = runIntegratedTick(cycle.state, q, "idle-loop-1", 1000);
  check("loop compat: the integrated loop accepts idle work and does not fail it", r.outcome.failed.indexOf(idleDev!.id) < 0, JSON.stringify(r.outcome));
  check("loop compat: integrated tick keeps the city state valid", validateState(r.city).length === 0, validateState(r.city).join(" | "));
}

// ---- 5. Errors are refused, not silently saved
{
  const L = DIR + "/bad-ledger.json";
  clean(L);
  check("ledger io: refuses to save an invalid ledger", throwsAny(() => saveLedger(L, { version: 1, entries: [{ tick: 1, cpi: 5, metrics: {} }] } as any)));
  check("ledger io: no file is written for an invalid ledger", !existsSync(L));
  writeFileSync(L, "{not json");
  check("ledger io: corrupt ledger file is rejected on load", throwsAny(() => loadLedger(L)));
  clean(L);
}

console.log("phase 4 wiring: " + pass + " passed, " + fail + " failed");
if (fail > 0) throw new Error("wiring tests failed: " + fail);
