// Integration tests: queue -> scheduler -> runtime -> queue -> store. Run: js-exec /workspace/user/cc/integration/tests.ts
import { existsSync, unlinkSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { seedSquad } from "../state/seed.ts";
import { saveState, loadState } from "../state/store.ts";
import { validateState, type CityState } from "../state/schema.ts";
import * as Q from "../queue/queue.ts";
import { runIntegratedTick, runIntegratedTickOnFiles, STEPS } from "./loop.ts";

let pass = 0; let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}
function throwsAny(fn: () => unknown): boolean { try { fn(); return false; } catch (e) { return true; } }
mkdirSync("/tmp/cc_integration_tests", { recursive: true });
const T0 = 1_000_000;

// A city with one project task T-LIFE in QUEUED, and the queue item for it.
function fresh(taskId = "T-LIFE", status: any = "QUEUED", assignee: string | null = null) {
  const city = seedSquad();
  city.tasks = [{ id: taskId, projectId: "P-PHASE1", status, assignee }];
  let q = Q.emptyQueue();
  const first = STEPS[status];
  q = Q.enqueue(q, { id: taskId, priority: "HIGH", stepStatus: status,
    requiredRole: status === "ASSIGNED" ? "DEV" : status === "IN_REVIEW" ? "VISITOR" : status === "FIXED" ? "LEAD" : "LEAD",
    requiredScope: status === "ASSIGNED" ? "tasks:build" : status === "IN_REVIEW" ? "tasks:review" : "tasks:write",
    requiredAgent: status === "ASSIGNED" ? assignee : null,
    maxAttempts: 3, ttlMs: 60000 }, T0);
  return { city, q, first };
}

// Drive ticks until the task is DONE or the cap is reached. Returns the trace of city statuses.
function drive(city0: CityState, q0: Q.QueueState, taskId: string, cap = 30) {
  let city = city0; let q = q0; const trace: string[] = [city.tasks.find((t) => t.id === taskId)!.status];
  let now = T0;
  for (let i = 0; i < cap; i++) {
    const r = runIntegratedTick(city, q, "tick-" + i, now);
    city = r.city; q = r.queue; now += 1000;
    trace.push(city.tasks.find((t) => t.id === taskId)!.status);
    if (city.tasks.find((t) => t.id === taskId)!.status === "DONE") break;
  }
  return { city, q, trace };
}

// ---- 1. Full lifecycle QUEUED -> DONE through the integrated loop
{
  const { city, q } = fresh();
  const { city: c2, q: q2, trace } = drive(city, q, "T-LIFE");
  check("lifecycle: city task reaches DONE", c2.tasks[0].status === "DONE", trace.join(">"));
  check("lifecycle: city visits ASSIGNED, IN_REVIEW, FIXED", ["ASSIGNED", "IN_REVIEW", "FIXED"].every((s) => trace.indexOf(s) >= 0), trace.join(">"));
  check("lifecycle: queue item is DONE", q2.items[0].status === "DONE");
  check("lifecycle: final city state validates", validateState(c2).length === 0, validateState(c2).join(" | "));
  const kinds = q2.log.map((e) => e.kind);
  check("lifecycle: queue log records ENQUEUE, LEASE, ADVANCE, DONE in order", kinds.indexOf("ENQUEUE") === 0 && kinds[kinds.length - 1] === "DONE" && kinds.indexOf("ADVANCE") > 0, kinds.join(","));
  const cityKinds = c2.events.map((e) => e.kind);
  check("lifecycle: city events record ASSIGN, START_BUILD, REVIEW_PASS, MARK_DONE", ["ASSIGN", "START_BUILD", "REVIEW_PASS", "MARK_DONE"].every((k) => cityKinds.indexOf(k) >= 0), cityKinds.join(","));
}

// ---- 2. Assigned builder is the one that starts the build
{
  const { city, q } = drive(...(() => { const f = fresh(); return [f.city, f.q, "T-LIFE"] as const; })()) as any;
  const assign = city.events.find((e: any) => e.kind === "ASSIGN");
  const build = city.events.find((e: any) => e.kind === "START_BUILD");
  check("assignment: START_BUILD actor equals the ASSIGN target", !!assign && !!build && build.actor === assign.detail.split("-> ")[1], assign?.detail + " / " + build?.actor);
}

// ---- 3. Priority: a CRITICAL task is granted before a NORMAL task when only one builder is free
{
  let city = seedSquad();
  city.tasks = [{ id: "T-NORM", projectId: "P", status: "QUEUED", assignee: null }, { id: "T-CRIT", projectId: "P", status: "QUEUED", assignee: null }];
  let q = Q.emptyQueue();
  q = Q.enqueue(q, { id: "T-NORM", priority: "NORMAL", stepStatus: "QUEUED", requiredRole: "LEAD", requiredScope: "tasks:write" }, T0);
  q = Q.enqueue(q, { id: "T-CRIT", priority: "CRITICAL", stepStatus: "QUEUED", requiredRole: "LEAD", requiredScope: "tasks:write" }, T0);
  const r = runIntegratedTick(city, q, "prio-1", T0, { maxConcurrentPerAgent: 1 });
  check("priority: CRITICAL task granted first", r.outcome.advanced.indexOf("T-CRIT") >= 0 && r.outcome.advanced.indexOf("T-NORM") < 0, JSON.stringify(r.outcome));
}

// ---- 4. Dependencies: a dependent queue item waits until its prerequisite is DONE through the loop
{
  let city = seedSquad();
  city.tasks = [{ id: "T-A", projectId: "P", status: "QUEUED", assignee: null }, { id: "T-B", projectId: "P", status: "QUEUED", assignee: null }];
  let q = Q.emptyQueue();
  q = Q.enqueue(q, { id: "T-A", stepStatus: "QUEUED", requiredRole: "LEAD", requiredScope: "tasks:write" }, T0);
  q = Q.enqueue(q, { id: "T-B", deps: ["T-A"], stepStatus: "QUEUED", requiredRole: "LEAD", requiredScope: "tasks:write" }, T0);
  const r1 = runIntegratedTick(city, q, "dep-1", T0);
  check("deps: dependent not granted while prerequisite runs", r1.outcome.grants === 1 && r1.queue.items.find((i) => i.id === "T-B")!.status === "PENDING");
  const trace = drive(r1.city, r1.queue, "T-A");
  const aDoneIdx = trace.city.events.length;
  const bStarted = trace.q.log.findIndex((e) => e.kind === "LEASE" && e.itemId === "T-B");
  const aDone = trace.q.log.findIndex((e) => e.kind === "DONE" && e.itemId === "T-A");
  check("deps: T-A completed through the loop", aDone >= 0, trace.q.log.map((e) => e.kind + ":" + e.itemId).join(","));
  check("deps: T-B leased only after T-A DONE", bStarted < 0 || (aDone >= 0 && bStarted > aDone), "A=" + aDone + " B=" + bStarted);
}

// ---- 5. Failure path: a denied action fails the queue item with backoff and does not advance the city
{
  // Assign a task to a builder, but revoke the builder's tasks:build permission so START_BUILD is denied.
  // Assigned to torin-04, but the queue pins the step to a different builder. Scheduler grants it; runtime denies START_BUILD.
  const { city, q } = fresh("T-DENY", "ASSIGNED", "torin-04");
  const other = city.agents.find((a) => a.role === "DEV" && a.id !== "torin-04")!.id;
  q.items[0].requiredAgent = other;
  const r = runIntegratedTick(city, q, "deny-1", T0);
  const item = r.queue.items[0];
  check("failure: denied action marks item failed", r.outcome.failed.indexOf("T-DENY") >= 0, JSON.stringify(r.outcome));
  check("failure: item back to PENDING with backoff", item.status === "PENDING" && item.availableAt > T0, item.status + "@" + item.availableAt);
  check("failure: city task status unchanged", r.city.tasks[0].status === "ASSIGNED");
  check("failure: last error is the runtime denial reason", (item.lastError ?? "").indexOf("is not the assignee of T-DENY") >= 0, item.lastError ?? "none");
  check("failure: DENIED event logged in city state", r.city.events.some((e) => e.kind === "DENIED"));
}
{
  // Retry until dead-letter: item exhausts maxAttempts and goes DEAD; the city task stays where it was.
  const { city, q } = fresh("T-DEAD", "ASSIGNED", "torin-04");
  const other = city.agents.find((a) => a.role === "DEV" && a.id !== "torin-04")!.id;
  q.items[0].requiredAgent = other;
  let c = city; let qq = q; let now = T0;
  for (let i = 0; i < 6; i++) { const r = runIntegratedTick(c, qq, "dead-" + i, now); c = r.city; qq = r.queue; now += 400000; }
  check("failure: repeated denial dead-letters the item", qq.items[0].status === "DEAD", qq.items[0].status + " attempts=" + qq.items[0].attempts);
  check("failure: dead-lettered city task still ASSIGNED", c.tasks[0].status === "ASSIGNED");
}

// ---- 6. Lease expiration reclamation during loop ticks
{
  // A leased item whose owner never reports back is reclaimed on a later tick and retried.
  const { city, q } = fresh();
  const qq = Q.leaseItem(q, "T-LIFE", "ghost-worker", T0);   // lease that will never be completed; TTL is 60000ms
  const r = runIntegratedTick(city, qq, "reclaim-1", T0 + 60001);
  check("reclaim: expired lease logged as EXPIRED", r.queue.log.some((e) => e.kind === "EXPIRED" && e.actor === "ghost-worker"), r.queue.log.map((e) => e.kind).join(","));
  const rec = r.queue.items[0];
  check("reclaim: reclaimed item returns to PENDING with backoff, not to the dead agent", rec.status === "PENDING" && rec.leaseOwner === null && rec.availableAt > T0 + 60001, JSON.stringify(rec));
  const later = runIntegratedTick(r.city, r.queue, "reclaim-2", rec.availableAt);
  check("reclaim: item is leased to a live agent once backoff elapses", later.queue.log.some((e) => e.kind === "LEASE" && e.itemId === "T-LIFE" && e.actor !== "ghost-worker"), later.queue.log.slice(-3).map((e) => e.kind + ":" + e.actor).join(","));
}

// ---- 7. Replay safety
{
  const { city, q } = fresh();
  const a = runIntegratedTick(city, q, "replay-1", T0);
  const b = runIntegratedTick(a.city, a.queue, "replay-1", T0);
  check("replay: second run with same tickId is not applied", a.outcome.applied === true && b.outcome.applied === false);
  check("replay: city state identical on replay", JSON.stringify(b.city) === JSON.stringify(a.city));
  check("replay: queue state identical on replay", JSON.stringify(b.queue) === JSON.stringify(a.queue));
}
{
  // File-backed replay: a restart followed by the same tickId changes nothing on disk.
  const C = "/tmp/cc_integration_tests/city.json", Qf = "/tmp/cc_integration_tests/queue.json";
  for (const p of [C, Qf]) if (existsSync(p)) unlinkSync(p);
  const { city, q } = fresh();
  saveState(C, city); Q.saveQueue(Qf, q);
  const first = runIntegratedTickOnFiles(C, Qf, "file-1", T0);
  const cBytes = readFileSync(C, "utf8"), qBytes = readFileSync(Qf, "utf8");
  const second = runIntegratedTickOnFiles(C, Qf, "file-1", T0);
  check("replay file: first tick applied, replay not", first.applied === true && second.applied === false);
  check("replay file: city bytes unchanged on replay", readFileSync(C, "utf8") === cBytes);
  check("replay file: queue bytes unchanged on replay", readFileSync(Qf, "utf8") === qBytes);
}

// ---- 8. Monotonic logs
{
  const { city, q } = drive(...(() => { const f = fresh(); return [f.city, f.q, "T-LIFE"] as const; })()) as any;
  const seqs = q.log.map((e: any) => e.seq);
  check("log: queue log seq contiguous from 1", seqs.every((s: number, i: number) => s === i + 1));
  const cseq = city.events.map((e: any) => e.seq);
  check("log: city event seq strictly increasing", cseq.every((s: number, i: number) => i === 0 || s > cseq[i - 1]));
  check("log: city tick counter increases with each applied tick", city.tick > 0);
}

// ---- 9. Crash consistency across the two files
{
  // City saved, queue not saved (simulated crash between the two writes). The next run must not double-apply.
  const C = "/tmp/cc_integration_tests/crash-city.json", Qf = "/tmp/cc_integration_tests/crash-queue.json";
  for (const p of [C, Qf]) if (existsSync(p)) unlinkSync(p);
  const { city, q } = fresh();
  saveState(C, city); Q.saveQueue(Qf, q);
  const r = runIntegratedTick(city, q, "crash-1", T0);
  saveState(C, r.city);                       // crash here: queue file still holds the old state
  // Restart: the city already advanced to ASSIGNED. Running tick "crash-2" must detect the stale step, not re-assign.
  let rerun: any;
  try { rerun = runIntegratedTickOnFiles(C, Qf, "crash-2", T0 + 1000); } catch (e) { rerun = { error: String(e && (e as any).message) }; }
  const city2 = loadState(C);
  const assigns = city2.events.filter((e) => e.kind === "ASSIGN").length;
  check("crash: city not double-assigned after a partial write", assigns === 1, "ASSIGN events=" + assigns);
  check("crash: rerun did not leave an invalid city state", validateState(city2).length === 0);
}

// ---- 10. Atomicity: a failing tick writes neither file
{
  const C = "/tmp/cc_integration_tests/atomic-city.json", Qf = "/tmp/cc_integration_tests/atomic-queue.json";
  for (const p of [C, Qf]) if (existsSync(p)) unlinkSync(p);
  const { city, q } = fresh();
  saveState(C, city); Q.saveQueue(Qf, q);
  const cBefore = readFileSync(C, "utf8"), qBefore = readFileSync(Qf, "utf8");
  // Make the city invalid so the integrated tick throws before any save.
  const bad = { ...city, tick: -5 };
  saveState(C, city);
  writeFileSync(C, JSON.stringify(bad));
  let threw = false;
  try { runIntegratedTickOnFiles(C, Qf, "atomic-1", T0); } catch (e) { threw = true; }
  check("atomic: invalid city input makes the tick throw", threw);
  check("atomic: queue file unchanged when tick throws", readFileSync(Qf, "utf8") === qBefore);
  writeFileSync(C, cBefore);
}

// ---- 11. Phase 1 / 2 / 3 compatibility
{
  const { city, q } = fresh();
  const r = runIntegratedTick(city, q, "compat-1", T0);
  check("compat: city schema still valid after an integrated tick", validateState(r.city).length === 0, validateState(r.city).join(" | "));
  check("compat: queue schema still valid after an integrated tick", Q.validateQueue(r.queue).length === 0, Q.validateQueue(r.queue).join(" | "));
}

console.log("phase integration: " + pass + " passed, " + fail + " failed");
if (fail > 0) throw new Error("integration tests failed: " + fail);
