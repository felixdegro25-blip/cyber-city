// Phase 1 tests for the state layer. Run: js-exec /workspace/user/cc/state/tests.ts
import { validateState, emptyState, SCHEMA_VERSION, type CityState } from "./schema.ts";
import { saveState, loadState, applyTick, runTickOnFile, appendEvent, StoreError } from "./store.ts";
import { seedSquad } from "./seed.ts";
import { existsSync, readFileSync, writeFileSync, unlinkSync, renameSync } from "fs";

let pass = 0; let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (detail ? " :: " + detail : "")); }
}
function throwsStore(fn: () => unknown): boolean {
  try { fn(); return false; } catch (e) { return e instanceof StoreError; }
}
const DIR = "/tmp/cc_state_tests";
const P = DIR + "/city.json";
function cleanup() { for (const f of [P, P + ".tmp"]) if (existsSync(f)) unlinkSync(f); }

// 1. Seed validity
const seed = seedSquad();
check("seed: squad state validates", validateState(seed).length === 0, validateState(seed).join(" | "));
check("seed: five squad agents present", ["vance-01", "kora-02", "cipher-03", "torin-04", "nyx-05"].every(id => seed.agents.some(a => a.id === id)));
check("seed: seven districts", seed.districts.length === 7);

// 2. Schema rejections
const bad1 = { ...seedSquad(), agents: [...seedSquad().agents, { id: "vance-01", name: "dup", role: "LEAD", district: "D1" }] };
check("schema: duplicate agent id rejected", validateState(bad1).some(e => e.includes("duplicate agent")));
const bad2 = seedSquad(); bad2.tasks = [{ id: "X", projectId: "NOPE", status: "QUEUED", assignee: null }];
check("schema: task with unknown project rejected", validateState(bad2).some(e => e.includes("unknown project")));
const bad3 = seedSquad(); bad3.tasks = [{ id: "X", projectId: "P-PHASE1", status: "BOGUS" as any, assignee: null }];
check("schema: invalid task status rejected", validateState(bad3).some(e => e.includes("invalid status")));
const bad4 = seedSquad(); bad4.agents[0].district = "D99";
check("schema: agent with unknown district rejected", validateState(bad4).some(e => e.includes("unknown district")));
const bad5 = seedSquad(); bad5.resources = [{ id: "R", kind: "CREDITS", amount: -5, owner: "CITY" }];
check("schema: negative resource rejected", validateState(bad5).some(e => e.includes("amount invalid")));
const bad6 = seedSquad(); bad6.events = [{ seq: 2, tick: 0, kind: "A", actor: "x", detail: "" }, { seq: 1, tick: 0, kind: "B", actor: "x", detail: "" }];
check("schema: non-increasing event seq rejected", validateState(bad6).some(e => e.includes("seq")));
const bad7 = seedSquad(); bad7.permissions = [{ agentId: "ghost", scope: "x", granted: true }];
check("schema: permission for unknown agent rejected", validateState(bad7).some(e => e.includes("unknown agent")));
const bad8 = { ...seedSquad(), schemaVersion: 99 };
check("schema: wrong schemaVersion rejected", validateState(bad8).some(e => e.includes("schemaVersion")));
check("schema: null input rejected", validateState(null).length > 0);

// 3. Save and load round trip across a simulated restart
cleanup();
saveState(P, seed);
const reloaded = loadState(P);
check("persist: round trip equals original", JSON.stringify(reloaded) === JSON.stringify(seed));
check("persist: no temp file left after save", !existsSync(P + ".tmp"));
check("persist: missing file loads as valid empty state", (() => { cleanup(); const e = loadState(P); return validateState(e).length === 0 && e.agents.length === 0; })());

// 4. Refuse to save invalid state; file untouched
saveState(P, seed);
const before = readFileSync(P, "utf8");
check("persist: invalid state save throws", throwsStore(() => saveState(P, bad2)));
check("persist: failed save leaves prior file intact", readFileSync(P, "utf8") === before);

// 5. Corruption handling
writeFileSync(P, "{not json");
check("load: corrupt JSON throws StoreError", throwsStore(() => loadState(P)));
writeFileSync(P, JSON.stringify(bad2));
check("load: structurally invalid file throws StoreError", throwsStore(() => loadState(P)));

// 6. Idempotent tick
cleanup();
saveState(P, seed);
const apply = (st: CityState) => appendEvent(st, "HEARTBEAT", "vance-01", "tick");
const r1 = runTickOnFile(P, "hb-2026-12-09T1500", apply);
check("tick: first run applies", r1.applied === true && r1.tick === 1);
const r2 = runTickOnFile(P, "hb-2026-12-09T1500", apply);
check("tick: same tickId replay is a no-op", r2.applied === false && r2.tick === 1);
const after = loadState(P);
check("tick: replay did not add a second event", after.events.length === 1, "events=" + after.events.length);
const r3 = runTickOnFile(P, "hb-2026-12-09T1515", apply);
check("tick: new tickId applies", r3.applied === true && r3.tick === 2 && loadState(P).events.length === 2);
check("tick: empty tickId rejected", throwsStore(() => applyTick(seed, "", apply)));

// 7. Restart safety: repeat the same tick after a fresh load (simulated restart)
const restarted = runTickOnFile(P, "hb-2026-12-09T1515", apply);
check("restart: replaying last tick after restart is still a no-op", restarted.applied === false && loadState(P).tick === 2);

// 8. Tick that breaks invariants is rejected and does not persist
cleanup();
saveState(P, seed);
const breaking = (st: CityState) => ({ ...st, tasks: [{ id: "BAD", projectId: "NOPE", status: "QUEUED" as const, assignee: null }] });
check("tick: invariant-breaking tick throws", throwsStore(() => runTickOnFile(P, "hb-bad", breaking)));
check("tick: failed tick does not persist", loadState(P).tick === 0 && loadState(P).lastTickId === null);

// 9. Determinism: same inputs produce identical state
const a = applyTick(seedSquad(), "T1", apply).state;
const b = applyTick(seedSquad(), "T1", apply).state;
check("determinism: identical inputs give identical state", JSON.stringify(a) === JSON.stringify(b));

// 10. Event sequence continuity across ticks
let st = seedSquad();
for (let i = 0; i < 5; i++) st = applyTick(st, "t" + i, (x) => appendEvent(x, "K", "vance-01", "n" + i)).state;
check("events: five ticks give seq 1..5", st.events.map(e => e.seq).join(",") === "1,2,3,4,5");
check("events: final state validates", validateState(st).length === 0);

cleanup();
console.log("state layer: " + pass + " passed, " + fail + " failed");
if (fail > 0) throw new Error("state tests failed: " + fail);
