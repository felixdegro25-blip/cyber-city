// Phase 3 queue and scheduler tests. Run: js-exec /workspace/user/cc/queue/tests.ts
import { existsSync, unlinkSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { seedSquad } from "../state/seed.ts";
import { saveState, loadState, runTickOnFile } from "../state/store.ts";
import { validateState } from "../state/schema.ts";
import { runAgentTick } from "../runtime/runtime.ts";
import { HeuristicProvider } from "../runtime/provider.ts";
import * as Q from "./queue.ts";
import { schedule, eligibleAgents, currentLoad, DEFAULT_CONFIG } from "./scheduler.ts";

let pass = 0; let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}
function throwsAny(fn: () => unknown): boolean { try { fn(); return false; } catch (e) { return true; } }
mkdirSync("/tmp/cc_queue_tests", { recursive: true });
const T0 = 1_000_000;

// Build a queue from a spec list (in order), all enqueued at T0.
function build(specs: Q.EnqueueSpec[]): Q.QueueState {
  // Dependency-first ordering: enqueue each spec after its deps. Strict enqueue still rejects unknown deps.
  let q = Q.emptyQueue();
  const pending = specs.slice();
  let guard = 0;
  while (pending.length && guard++ < 1000) {
    const idx = pending.findIndex((s) => (s.deps ?? []).every((d) => q.items.some((i) => i.id === d)));
    if (idx < 0) break;
    q = Q.enqueue(q, pending.splice(idx, 1)[0], T0);
  }
  if (pending.length) throw new Error("build: unresolved dependencies for " + pending.map((s) => s.id).join(","));
  return q;
}
const pick = (q: Q.QueueState, id: string) => q.items.find((i) => i.id === id)!;

// ---- 1. Priority ordering
{
  const q = build([
    { id: "low1", priority: "LOW" },
    { id: "norm1", priority: "NORMAL" },
    { id: "crit1", priority: "CRITICAL" },
    { id: "high1", priority: "HIGH" },
    { id: "norm2", priority: "NORMAL" },
    { id: "crit2", priority: "CRITICAL" },
  ]);
  const order: string[] = [];
  let cur = q; let now = T0;
  for (let i = 0; i < 6; i++) {
    const r = Q.lease(cur, "w", now);
    if (!r.item) break;
    order.push(r.item.id);
    cur = Q.complete(r.state, r.item.id, "w", now);
  }
  check("priority: CRITICAL before HIGH before NORMAL before LOW", order.join(",") === "crit1,crit2,high1,norm1,norm2,low1", order.join(","));
}
{
  const q = build([{ id: "a", priority: "HIGH" }, { id: "b", priority: "HIGH" }, { id: "c", priority: "HIGH" }]);
  const r1 = Q.lease(q, "w", T0);
  const r2 = Q.lease(Q.complete(r1.state, "a", "w", T0), "w", T0);
  check("priority: FIFO within a tier", r1.item!.id === "a" && r2.item!.id === "b");
}
{
  // A higher-priority item enqueued later still wins.
  let q = build([{ id: "old-normal", priority: "NORMAL" }]);
  q = Q.enqueue(q, { id: "new-critical", priority: "CRITICAL" }, T0);
  check("priority: late CRITICAL beats early NORMAL", Q.lease(q, "w", T0).item!.id === "new-critical");
}

// ---- 2. Dependency resolution
{
  const q = build([{ id: "B", deps: ["A"] }, { id: "A" }]);
  const r = Q.lease(q, "w", T0);
  check("deps: blocked item not leased before its dependency", r.item!.id === "A", r.item?.id ?? "none");
}
{
  const q = build([{ id: "B", deps: ["A"] }, { id: "A" }]);
  const r = Q.lease(q, "w", T0);
  const after = Q.lease(Q.complete(r.state, "A", "w", T0), "w", T0);
  check("deps: dependent becomes ready after dependency is DONE", after.item!.id === "B");
}
{
  // A CRITICAL item blocked on a NORMAL dependency still waits; the dependency runs first.
  const q = build([{ id: "crit", priority: "CRITICAL", deps: ["dep"] }, { id: "dep", priority: "NORMAL" }]);
  check("deps: CRITICAL does not jump a blocking dependency", Q.lease(q, "w", T0).item!.id === "dep");
}
{
  // A chain A -> B -> C runs in order.
  let q = build([{ id: "C", deps: ["B"] }, { id: "B", deps: ["A"] }, { id: "A" }]);
  const seen: string[] = []; let cur = q;
  for (let i = 0; i < 3; i++) { const r = Q.lease(cur, "w", T0); seen.push(r.item!.id); cur = Q.complete(r.state, r.item!.id, "w", T0); }
  check("deps: chain runs in dependency order", seen.join(">") === "A>B>C", seen.join(">"));
}
{
  // Dependency on a dead item blocks forever (it is not DONE).
  let q = build([{ id: "X", maxAttempts: 1 }, { id: "Y", deps: ["X"] }]);
  const r = Q.lease(q, "w", T0);
  q = Q.fail(r.state, "X", "w", "boom", T0);
  check("deps: dependent stays blocked when dependency is DEAD", Q.lease(q, "w", T0 + 10_000_000).item === null);
}
{
  check("deps: unknown dependency rejected at enqueue", throwsAny(() => Q.enqueue(Q.emptyQueue(), { id: "Z", deps: ["missing"] }, T0)));
  check("deps: duplicate id rejected", throwsAny(() => build([{ id: "D" }, { id: "D" }])));
}
{
  // Cycle detection: validateQueue must reject a hand-built cycle.
  const q = build([{ id: "P" }, { id: "R" }]);
  const cyclic = { ...q, items: q.items.map((i) => (i.id === "P" ? { ...i, deps: ["R"] } : { ...i, deps: ["P"] })) };
  check("deps: cycle rejected by validateQueue", Q.validateQueue(cyclic).some((e) => e.indexOf("cycle") >= 0));
}

// ---- 3. Retry on failure with backoff, then dead letter
{
  let q = build([{ id: "flaky", maxAttempts: 3 }]);
  let now = T0;
  const r1 = Q.lease(q, "w", now);
  q = Q.fail(r1.state, "flaky", "w", "e1", now);
  check("retry: failed item returns to PENDING", pick(q, "flaky").status === "PENDING");
  check("retry: backoff delays re-lease", Q.lease(q, "w", now).item === null);
  now += Q.backoffMs(1);
  const r2 = Q.lease(q, "w", now);
  check("retry: re-leased after backoff", r2.item !== null && r2.item.attempts === 2);
  q = Q.fail(r2.state, "flaky", "w", "e2", now);
  now += Q.backoffMs(2);
  const r3 = Q.lease(q, "w", now);
  q = Q.fail(r3.state, "flaky", "w", "e3", now);
  check("retry: exhausted attempts go DEAD (dead-letter)", pick(q, "flaky").status === "DEAD" && pick(q, "flaky").attempts === 3);
  check("retry: lastError kept on dead item", pick(q, "flaky").lastError === "e3");
  check("retry: DEAD item is never leased", Q.lease(q, "w", now + 10_000_000).item === null);
}
{
  // Exponential backoff schedule, capped at 5 minutes.
  check("backoff: 1s, 2s, 4s", Q.backoffMs(1) === 1000 && Q.backoffMs(2) === 2000 && Q.backoffMs(3) === 4000);
  check("backoff: capped at 300000 ms", Q.backoffMs(50) === 300000);
}
{
  // Requeue a dead item resets attempts.
  let q = build([{ id: "d", maxAttempts: 1 }]);
  q = Q.fail(Q.lease(q, "w", T0).state, "d", "w", "x", T0);
  q = Q.requeueDead(q, "d", T0);
  check("dead: requeue returns item to PENDING with attempts reset", pick(q, "d").status === "PENDING" && pick(q, "d").attempts === 0);
  check("dead: requeue of a non-dead item throws", throwsAny(() => Q.requeueDead(build([{ id: "n" }]), "n", T0)));
}

// ---- 4. Timeouts and TTL
{
  let q = build([{ id: "slow", ttlMs: 5000, maxAttempts: 3 }]);
  q = Q.lease(q, "w", T0).state;
  check("timeout: lease active before expiry", Q.expireLeases(q, T0 + 4999).items[0].status === "LEASED");
  const expired = Q.expireLeases(q, T0 + 5000);
  check("timeout: lease expires at TTL and returns to PENDING", pick(expired, "slow").status === "PENDING");
  check("timeout: expiry sets lastError", /expired/.test(pick(expired, "slow").lastError ?? ""));
  check("timeout: expired lease can be re-leased after backoff", Q.lease(expired, "w2", T0 + 5000 + Q.backoffMs(1)).item !== null);
}
{
  // Timeout counts against attempts; after maxAttempts expiries the item is DEAD.
  let q = build([{ id: "hang", ttlMs: 1000, maxAttempts: 2 }]);
  let now = T0;
  q = Q.lease(q, "w", now).state; now += 1000;
  q = Q.expireLeases(q, now);
  now += Q.backoffMs(1);
  q = Q.lease(q, "w", now).state; now += 1000;
  q = Q.expireLeases(q, now);
  check("timeout: repeated expiry exhausts attempts to DEAD", pick(q, "hang").status === "DEAD");
}
{
  // Completing an expired lease is rejected.
  let q = build([{ id: "late", ttlMs: 1000 }]);
  q = Q.lease(q, "w", T0).state;
  check("timeout: completing after expiry throws", throwsAny(() => Q.complete(q, "late", "w", T0 + 1000)));
}

// ---- 5. Lease ownership
{
  let q = build([{ id: "own" }]);
  q = Q.lease(q, "w1", T0).state;
  check("ownership: another worker cannot complete", throwsAny(() => Q.complete(q, "own", "w2", T0)));
  check("ownership: another worker cannot fail", throwsAny(() => Q.fail(q, "own", "w2", "x", T0)));
  check("ownership: owner can complete", pick(Q.complete(q, "own", "w1", T0), "own").status === "DONE");
}

// ---- 6. Scheduler: role, scope, and concurrency
const squadState = seedSquad();
{
  // Role filter: a DEV-only item goes to a DEV, never to the LEAD.
  const q = build([{ id: "build-it", requiredRole: "DEV", requiredScope: "tasks:build" }]);
  const r = schedule(squadState, q, T0);
  check("scheduler: DEV-only item granted to a DEV", r.grants.length === 1 && ["torin-04", "nyx-05"].indexOf(r.grants[0].agentId) >= 0, JSON.stringify(r.grants));
}
{
  // Scope filter: a tasks:review item goes only to an agent holding tasks:review (kora-02).
  const q = build([{ id: "review-it", requiredScope: "tasks:review" }]);
  const r = schedule(squadState, q, T0);
  check("scheduler: scope-required item goes to permitted agent only", r.grants.length === 1 && r.grants[0].agentId === "kora-02", JSON.stringify(r.grants));
}
{
  // Revoked permission removes the agent from eligibility.
  const s = seedSquad();
  s.permissions = s.permissions.map((p) => p.agentId === "kora-02" && p.scope === "tasks:review" ? { ...p, granted: false } : p);
  const q = build([{ id: "review-it", requiredScope: "tasks:review" }]);
  check("scheduler: revoked scope yields no grant", schedule(s, q, T0).grants.length === 0);
}
{
  // Concurrency cap: with maxConcurrentPerAgent=1, two DEV items get two different DEVs; a third waits.
  const q = build([
    { id: "d1", requiredRole: "DEV", requiredScope: "tasks:build" },
    { id: "d2", requiredRole: "DEV", requiredScope: "tasks:build" },
    { id: "d3", requiredRole: "DEV", requiredScope: "tasks:build" },
  ]);
  const r = schedule(squadState, q, T0, { maxConcurrentPerAgent: 1 });
  const agents = r.grants.map((g) => g.agentId);
  check("scheduler: concurrency cap 1 grants two DEV items to two different DEVs", r.grants.length === 2 && new Set(agents).size === 2, JSON.stringify(r.grants));
  check("scheduler: third DEV item waits when both DEVs are at cap", schedule(squadState, r.queue, T0, { maxConcurrentPerAgent: 1 }).grants.length === 0);
}
{
  // Cap 2: an agent can hold two leases, so all three DEV items can be granted across two DEVs.
  const q = build([
    { id: "d1", requiredRole: "DEV", requiredScope: "tasks:build" },
    { id: "d2", requiredRole: "DEV", requiredScope: "tasks:build" },
    { id: "d3", requiredRole: "DEV", requiredScope: "tasks:build" },
  ]);
  const r = schedule(squadState, q, T0, { maxConcurrentPerAgent: 2 });
  check("scheduler: cap 2 grants three DEV items across two DEVs", r.grants.length === 3, JSON.stringify(r.grants));
}
{
  // Load accounting matches leases held.
  const q = build([{ id: "x1" }, { id: "x2" }]);
  const r = schedule(squadState, q, T0, { maxConcurrentPerAgent: 5 });
  const load = currentLoad(r.queue);
  check("scheduler: currentLoad equals granted leases", Object.values(load).reduce((a, b) => a + b, 0) === 2);
}
{
  // Determinism: same inputs, same grants.
  const q = build([{ id: "a1", requiredRole: "DEV", requiredScope: "tasks:build" }, { id: "a2", priority: "HIGH" }]);
  const a = JSON.stringify(schedule(squadState, q, T0).grants);
  const b = JSON.stringify(schedule(squadState, q, T0).grants);
  check("scheduler: deterministic grants", a === b);
}
{
  // Expired leases are reclaimed before scheduling, freeing capacity.
  // Two DEVs, cap 1 each: busy and next both get granted on pass one (one per DEV).
  // A third item must wait until a lease expires and is reclaimed.
  const q = build([
    { id: "busy", ttlMs: 1000, requiredRole: "DEV", requiredScope: "tasks:build" },
    { id: "next", requiredRole: "DEV", requiredScope: "tasks:build" },
    { id: "third", requiredRole: "DEV", requiredScope: "tasks:build" },
  ]);
  const first = schedule(squadState, q, T0, { maxConcurrentPerAgent: 1 });
  check("scheduler: first pass grants two items to two DEVs", first.grants.length === 2, JSON.stringify(first.grants));
  check("scheduler: third item waits while both DEVs are at cap", first.queue.items.find((i) => i.id === "third")!.status === "PENDING");
  const later = schedule(squadState, first.queue, T0 + 1000, { maxConcurrentPerAgent: 1 });
  check("scheduler: expired leases free capacity for the third item", later.grants.some((g) => g.itemId === "third"), JSON.stringify(later.grants));
}

// ---- 7. Compatibility with Phase 1 store and Phase 2 runtime
{
  // A scheduled queue item can be applied to the city state through the Phase 2 runtime, and the city state stays valid.
  const city = seedSquad();
  const q = build([{ id: "T-STORE", priority: "HIGH" }]);
  const sched = schedule(city, q, T0);
  check("compat: queue grant references a real city task", city.tasks.some((t) => t.id === "T-STORE") && sched.grants[0].itemId === "T-STORE");
  const after = runAgentTick(city, "compat-1", new HeuristicProvider()).state;
  check("compat: Phase 2 tick keeps city state valid", validateState(after).length === 0, validateState(after).join(" | "));
}

// ---- 8. Restart recovery and atomic persistence
{
  const P = "/tmp/cc_queue_tests/q.json";
  if (existsSync(P)) unlinkSync(P);
  let q = build([{ id: "r1", priority: "CRITICAL" }, { id: "r2", deps: ["r1"] }, { id: "r3", ttlMs: 1000 }]);
  q = Q.lease(q, "w", T0).state;   // r1 leased
  q = Q.lease(q, "w2", T0).state;  // r3 leased (ttl 1s)
  Q.saveQueue(P, q);
  // Simulated restart: reload from disk.
  const reloaded = Q.loadQueue(P);
  check("restart: reloaded queue equals saved queue", JSON.stringify(reloaded) === JSON.stringify(q));
  check("restart: leases survive reload", pick(reloaded, "r1").status === "LEASED" && pick(reloaded, "r1").leaseOwner === "w");
  // After restart, expired leases are reclaimed.
  const recovered = Q.expireLeases(reloaded, T0 + 2000);
  check("restart: expired lease reclaimed after restart", pick(recovered, "r3").status === "PENDING");
  check("restart: unexpired lease kept after restart", pick(recovered, "r1").status === "LEASED");
  unlinkSync(P);
}
{
  // Idempotent op: replaying an opId after a restart changes nothing.
  const P = "/tmp/cc_queue_tests/op.json";
  if (existsSync(P)) unlinkSync(P);
  Q.saveQueue(P, build([{ id: "o1" }]));
  const a = Q.runQueueOpOnFile(P, "op-lease-1", (s) => Q.lease(s, "w", T0).state);
  const bytesAfterFirst = readFileSync(P, "utf8");
  const b = Q.runQueueOpOnFile(P, "op-lease-1", (s) => Q.lease(s, "w", T0).state);
  check("restart idempotency: first op applied", a.applied === true);
  check("restart idempotency: replayed op not applied", b.applied === false);
  check("restart idempotency: file unchanged on replay", readFileSync(P, "utf8") === bytesAfterFirst);
  unlinkSync(P);
}
{
  // Crash mid-op: an op that throws leaves the previous file intact.
  const P = "/tmp/cc_queue_tests/crash.json";
  if (existsSync(P)) unlinkSync(P);
  Q.saveQueue(P, build([{ id: "c1" }]));
  const before = readFileSync(P, "utf8");
  let threw = false;
  try { Q.runQueueOpOnFile(P, "crash-op", () => { throw new Error("power cut"); }); } catch (e) { threw = true; }
  check("crash: failing op throws", threw);
  check("crash: file unchanged after failing op", readFileSync(P, "utf8") === before);
  check("crash: no temp file left behind after failing op", !existsSync(P + ".tmp"));
  // A stale .tmp from an interrupted write must not affect load.
  writeFileSync(P + ".tmp", "{partial");
  let loadOk = true;
  try { Q.loadQueue(P); } catch (e) { loadOk = false; }
  check("crash: stale .tmp ignored by load", loadOk);
  unlinkSync(P);
  if (existsSync(P + ".tmp")) unlinkSync(P + ".tmp");
}
{
  // Corrupt file: load rejects it rather than silently resetting.
  const P = "/tmp/cc_queue_tests/corrupt.json";
  writeFileSync(P, "{not json");
  check("crash: corrupt queue file rejected", throwsAny(() => Q.loadQueue(P)));
  writeFileSync(P, JSON.stringify({ version: 1, seq: 0, lastOpId: null, items: [{ id: "x", priority: "BOGUS" }] }));
  check("crash: invalid queue file rejected", throwsAny(() => Q.loadQueue(P)));
  unlinkSync(P);
}
{
  // Invalid save is refused and nothing is written.
  const P = "/tmp/cc_queue_tests/badsave.json";
  if (existsSync(P)) unlinkSync(P);
  const bad = { ...build([{ id: "z" }]), seq: -1 };
  check("crash: saving invalid queue throws", throwsAny(() => Q.saveQueue(P, bad)));
  check("crash: invalid save leaves no file", !existsSync(P));
}

console.log("phase 3 queue: " + pass + " passed, " + fail + " failed");
if (fail > 0) throw new Error("queue tests failed: " + fail);
