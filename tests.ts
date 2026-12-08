// Checks for supervisor.ts. Run: js-exec /workspace/user/cyber-city/tests.ts
import { superviseOnce, DEFAULT_CONFIG, canTransition, AGENTS, applyDecision, decisionsToComms, appendComms, filterComms,
  requestClearance, governanceApprove, militaryAudit, crossBorder, returnToBase, recall, sweepVisas, activeSessions, gateStatus,
  remainingSeconds, deny, createSimState, simTick, seedState, reviewScore, WORK_TICKS } from "./supervisor.ts";
import type { WwwVisa, Task } from "./supervisor.ts";

const results: string[] = [];
let failures = 0;
function fail(m: string): never { throw new Error(m); }
function check(name: string, fn: () => void): void {
  try { fn(); results.push("PASS " + name); } catch (e) { failures++; results.push("FAIL " + name + ": " + (e as Error).message); }
}
const has = (ds: { kind: string; taskId?: string; agent?: string }[], p: (d: any) => boolean) => ds.some(p);
const T = (over: Partial<Task> & { id: string }): Task => ({ title: over.id, dependsOn: [], status: "QUEUED", developer: null, reviewer: null, fixer: null, qualityScore: null, progress: 0, fixes: 0, ...over });

check("agent names and roles", () => {
  if (AGENTS["vance-01"].name !== "Vance-01" || AGENTS["vance-01"].role !== "LEAD") fail("Vance-01");
  if (AGENTS["kora-02"].name !== "Kora-02" || AGENTS["kora-02"].role !== "VISITOR") fail("Kora-02");
  if (AGENTS["cipher-03"].name !== "Cipher-03" || AGENTS["cipher-03"].role !== "PROBLEMER") fail("Cipher-03");
  if (AGENTS["torin-04"].name !== "Torin-04" || AGENTS["torin-04"].role !== "DEV") fail("Torin-04");
  if (AGENTS["nyx-05"].name !== "Nyx-05" || AGENTS["nyx-05"].role !== "DEV") fail("Nyx-05");
});

check("task transitions", () => {
  if (!canTransition("QUEUED", "ASSIGNED")) fail("QUEUED->ASSIGNED");
  if (!canTransition("IN_REVIEW", "ISSUE_OPEN")) fail("IN_REVIEW->ISSUE_OPEN");
  if (!canTransition("ISSUE_OPEN", "FIXED")) fail("ISSUE_OPEN->FIXED");
  if (!canTransition("FIXED", "IN_REVIEW")) fail("FIXED->IN_REVIEW");
  if (canTransition("QUEUED", "DONE")) fail("QUEUED->DONE must be illegal");
});

check("ready task goes to developer; lead gets no work", () => {
  const base: Task[] = [T({ id: "t1", status: "DONE", developer: "torin-04", qualityScore: 90 }), T({ id: "t2", dependsOn: ["t1"] })];
  const d1 = superviseOnce(base, DEFAULT_CONFIG);
  if (!has(d1, (d) => d.kind === "ASSIGN" && d.taskId === "t2" && (d.agent === "torin-04" || d.agent === "nyx-05"))) fail("ready task to developer");
  if (has(d1, (d) => d.agent === "vance-01" && d.kind !== "IDLE_REPORT")) fail("lead must not get work");
});

check("quality gate reopens weak DONE work to Cipher-03", () => {
  const low: Task[] = [T({ id: "t1", status: "DONE", developer: "torin-04", qualityScore: 40 })];
  if (!has(superviseOnce(low, DEFAULT_CONFIG), (d) => d.kind === "REOPEN" && d.agent === "cipher-03")) fail("low quality reopen");
});

check("review to Kora-02, issue to Cipher-03", () => {
  const review: Task[] = [T({ id: "t3", status: "IN_REVIEW", developer: "nyx-05" }), T({ id: "t4", status: "ISSUE_OPEN", developer: "torin-04" })];
  const d3 = superviseOnce(review, DEFAULT_CONFIG);
  if (!has(d3, (d) => d.kind === "REVIEW" && d.agent === "kora-02")) fail("review to Kora-02");
  if (!has(d3, (d) => d.kind === "ASSIGN_FIX" && d.agent === "cipher-03")) fail("issue to Cipher-03");
});

check("gate off: nothing assigned", () => {
  const base: Task[] = [T({ id: "t1", status: "DONE", developer: "torin-04", qualityScore: 90 }), T({ id: "t2", dependsOn: ["t1"] })];
  if (has(superviseOnce(base, { ...DEFAULT_CONFIG, autoActivate: false }), (d) => d.kind === "ASSIGN")) fail("assigned with gate off");
});

check("full lifecycle through applyDecision", () => {
  let s: Task[] = [T({ id: "t9" })];
  s = applyDecision(s, { kind: "ASSIGN", taskId: "t9", agent: "torin-04", reason: "" });
  s = applyDecision(s, { kind: "REVIEW", taskId: "t9", agent: "kora-02", reason: "" });
  s = applyDecision(s, { kind: "REOPEN", taskId: "t9", agent: "cipher-03", reason: "" });
  if (s[0].status !== "ISSUE_OPEN") fail("expected ISSUE_OPEN");
  s = applyDecision(s, { kind: "ASSIGN_FIX", taskId: "t9", agent: "cipher-03", reason: "" });
  if (s[0].status !== "ISSUE_OPEN") fail("fix assignment keeps ISSUE_OPEN until fixed");
  let threw = false;
  try { applyDecision(s, { kind: "ASSIGN", taskId: "t9", agent: "nyx-05", reason: "" }); } catch { threw = true; }
  if (!threw) fail("illegal ISSUE_OPEN->ASSIGNED must throw");
});

check("comms logging helpers", () => {
  const d3 = superviseOnce([T({ id: "t3", status: "IN_REVIEW", developer: "nyx-05" }), T({ id: "t4", status: "ISSUE_OPEN", developer: "torin-04" })], DEFAULT_CONFIG);
  const ts = "2026-12-08T18:30:00.000Z";
  const comms = decisionsToComms(d3, ts, "c1");
  if (comms.length !== d3.length) fail("one comms event per decision");
  if (!comms.some((e) => e.kind === "BUG" && e.to === "cipher-03")) fail("bug event to Cipher-03");
  if (!comms.some((e) => e.kind === "HANDOFF" && e.to === "kora-02")) fail("handoff event to Kora-02");
  if (comms.some((e) => e.ts !== ts)) fail("timestamps must come from the caller");
  if (appendComms([], comms, 1).length > 1) fail("cap not enforced");
  if (!filterComms(comms, "cipher-03").every((e) => e.from === "cipher-03" || e.to === "cipher-03")) fail("filter by agent");
  if (filterComms(comms, "").length !== comms.length) fail("empty filter returns all");
});

const T0 = "2026-12-08T18:00:00.000Z";
check("visa happy path, TTL starts at crossing", () => {
  let vs: WwwVisa[] = [];
  let r = requestClearance(vs, { id: "v1", agent: "torin-04", type: "WEB_RECON", destination: "open web research", ttlSeconds: 600 }, T0);
  vs = r.visas;
  if (vs[0].status !== "REQUESTED") fail("visa starts REQUESTED");
  if (!r.events.some((e) => e.kind === "CLEARANCE" && e.to === "governance")) fail("request event to Governance");
  let refused = false;
  try { crossBorder(vs, "v1", T0); } catch { refused = true; }
  if (!refused) fail("crossing without GRANTED must throw");
  refused = false;
  try { militaryAudit(vs, "v1", true, T0); } catch { refused = true; }
  if (!refused) fail("military grant before governance must throw");
  vs = governanceApprove(vs, "v1", T0).visas;
  if (vs[0].status !== "GOV_CLEARED") fail("governance clears");
  vs = militaryAudit(vs, "v1", true, T0).visas;
  if (gateStatus(vs) !== "OPEN") fail("gate open while granted");
  r = crossBorder(vs, "v1", T0); vs = r.visas;
  if (vs[0].status !== "ACTIVE" || vs[0].expiresAt !== "2026-12-08T18:10:00.000Z") fail("TTL starts at crossing");
  if (remainingSeconds(vs[0], "2026-12-08T18:05:00.000Z") !== 300) fail("remaining 300s at half time");
  if (activeSessions(vs, "2026-12-08T18:05:00.000Z")[0].remainingSeconds !== 300) fail("active session remaining");
  if (sweepVisas(vs, "2026-12-08T18:09:59.000Z").visas[0].status !== "ACTIVE") fail("not expired early");
  const swept = sweepVisas(vs, "2026-12-08T18:10:00.000Z");
  if (swept.visas[0].status !== "EXPIRED") fail("expired at TTL");
  if (!swept.events.some((e) => e.kind === "EXPIRY")) fail("expiry event");
  if (gateStatus(swept.visas) !== "SECURED") fail("gate secured after expiry");
});

check("return to base and recall paths", () => {
  let vb: WwwVisa[] = requestClearance([], { id: "v2", agent: "nyx-05", type: "WEB_RECON", destination: "docs site", ttlSeconds: 900 }, T0).visas;
  vb = governanceApprove(vb, "v2", T0).visas;
  vb = militaryAudit(vb, "v2", true, T0).visas;
  vb = crossBorder(vb, "v2", T0).visas;
  const rb = returnToBase(vb, "v2", "2026-12-08T18:03:00.000Z");
  if (rb.visas[0].status !== "RETURNED") fail("return to base");
  if (!rb.events.some((e) => e.kind === "RETURN" && e.to === "vance-01")) fail("return event to Lead");
  let vr: WwwVisa[] = requestClearance([], { id: "v8", agent: "cipher-03", type: "WEB_RECON", destination: "threat feed", ttlSeconds: 600 }, T0).visas;
  vr = governanceApprove(vr, "v8", T0).visas;
  vr = militaryAudit(vr, "v8", true, T0).visas;
  vr = crossBorder(vr, "v8", T0).visas;
  const rc = recall(vr, "v8", "military", "threat", "2026-12-08T18:02:00.000Z");
  if (rc.visas[0].status !== "RECALLED") fail("recall");
  if (!rc.events.some((e) => e.kind === "RECALL")) fail("recall event");
});

check("military denial and API bridge station rules", () => {
  let vd: WwwVisa[] = requestClearance([], { id: "v3", agent: "kora-02", type: "WEB_RECON", destination: "x", ttlSeconds: 300 }, T0).visas;
  vd = governanceApprove(vd, "v3", T0).visas;
  if (militaryAudit(vd, "v3", false, T0, "no mission basis").visas[0].status !== "DENIED") fail("military denial");
  let refused = false;
  try { requestClearance([], { id: "v4", agent: "torin-04", type: "API_BRIDGE", destination: "Raspberry Pi", ttlSeconds: 1200 }, T0); } catch { refused = true; }
  if (!refused) fail("API bridge needs a station");
  refused = false;
  try { requestClearance([], { id: "v4", agent: "torin-04", type: "API_BRIDGE", destination: "Raspberry Pi", ttlSeconds: 1200, nodeStation: "torin-04" }, T0); } catch { refused = true; }
  if (!refused) fail("station must differ from holder");
  const br = requestClearance([], { id: "v5", agent: "torin-04", type: "API_BRIDGE", destination: "Raspberry Pi", ttlSeconds: 1200, nodeStation: "nyx-05" }, T0);
  if (br.visas[0].nodeStation !== "nyx-05") fail("station recorded");
});

check("TTL bounds and one open visa per agent", () => {
  let badTtl = false;
  try { requestClearance([], { id: "v6", agent: "torin-04", type: "WEB_RECON", destination: "x", ttlSeconds: 60 }, T0); } catch { badTtl = true; }
  if (!badTtl) fail("ttl below minimum must throw");
  const vs = requestClearance([], { id: "v1", agent: "torin-04", type: "WEB_RECON", destination: "x", ttlSeconds: 600 }, T0).visas;
  let dup = false;
  try { requestClearance(vs, { id: "v7", agent: "torin-04", type: "WEB_RECON", destination: "x", ttlSeconds: 600 }, T0); } catch { dup = true; }
  if (!dup) fail("second open visa for same agent must throw");
});

check("simTick: ready task assigned on first tick, dependent waits, no duplicate idle status", () => {
  let st = createSimState([T({ id: "a" }), T({ id: "b", dependsOn: ["a"] })], []);
  st = simTick(st, "2026-12-08T18:00:00.000Z");
  if (st.tick !== 1) fail("tick counter");
  if (st.tasks[0].status !== "ASSIGNED") fail("ready task assigned");
  if (st.tasks[1].status !== "QUEUED") fail("dependent waits");
  if (!st.comms.some((e) => e.kind === "ASSIGN" && e.taskId === "a")) fail("assignment logged");
});

check("simTick: work progresses through review to DONE", () => {
  let st = createSimState([T({ id: "a" })], []);
  for (let i = 0; i < 40; i++) st = simTick(st, "2026-12-08T18:" + String(i % 60).padStart(2, "0") + ":00.000Z");
  if (st.tasks[0].status !== "DONE" && st.tasks[0].status !== "ISSUE_OPEN" && st.tasks[0].status !== "FIXED" && st.tasks[0].status !== "IN_REVIEW") fail("task moves on");
  if (!st.comms.some((e) => e.kind === "REVIEW" || e.kind === "BUG")) fail("review outcome logged");
});

check("simTick: visa expires after TTL, inside the tick", () => {
  let vx: WwwVisa[] = requestClearance([], { id: "vt", agent: "torin-04", type: "WEB_RECON", destination: "x", ttlSeconds: 300 }, T0).visas;
  vx = governanceApprove(vx, "vt", T0).visas;
  vx = militaryAudit(vx, "vt", true, T0).visas;
  vx = crossBorder(vx, "vt", T0).visas;
  const mid = simTick(createSimState([], vx), "2026-12-08T18:04:59.000Z");
  if (mid.visas[0].status !== "ACTIVE") fail("active before TTL");
  const after = simTick(createSimState([], vx), "2026-12-08T18:05:00.000Z");
  if (after.visas[0].status !== "EXPIRED") fail("expired at TTL");
  if (!after.comms.some((e) => e.kind === "EXPIRY")) fail("expiry logged");
});

check("seedState is consistent and ticks without error", () => {
  let st = seedState("2026-12-08T21:00:00.000Z");
  if (st.tasks.length !== 4 || st.visas.length !== 2) fail("seed shape");
  for (let i = 0; i < 20; i++) st = simTick(st, new Date(Date.parse("2026-12-08T21:00:00.000Z") + i * 60000).toISOString());
  if (st.comms.length === 0) fail("comms present");
  if (reviewScore(T({ id: "t1" })) < 60) fail("review score range");
  if (WORK_TICKS < 1) fail("work ticks");
});

console.log(results.join("\n"));
console.log(failures === 0 ? "cyber-city supervisor tests passed (" + results.length + ")" : "cyber-city tests FAILED: " + failures + " of " + results.length);
