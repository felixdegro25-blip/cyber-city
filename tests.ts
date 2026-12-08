// Checks for supervisor.ts. Run: js-exec /workspace/user/cyber-city/tests.ts
import { superviseOnce, DEFAULT_CONFIG, canTransition, AGENTS, applyDecision, decisionsToComms, appendComms, filterComms, requestClearance, governanceApprove, militaryAudit, crossBorder, returnToBase, recall, sweepVisas, activeSessions, gateStatus, remainingSeconds, deny } from "./supervisor.ts";
type WwwVisa = { id: string; agent: string; type: string; destination: string; status: any; ttlSeconds: number; requestedAt: string; govApprovedAt: string | null; militaryAuditAt: string | null; crossedAt: string | null; expiresAt: string | null; returnedAt: string | null; nodeStation: string | null; reason: string | null };
type Task = { id: string; title: string; dependsOn: string[]; status: any; developer: string | null; reviewer: string | null; fixer: string | null; qualityScore: number | null };

function fail(m: string): never { throw new Error(m); }
const has = (ds: { kind: string; taskId?: string; agent?: string }[], p: (d: any) => boolean) => ds.some(p);

// Names and roles
if (AGENTS["vance-01"].name !== "Vance-01" || AGENTS["vance-01"].role !== "LEAD") fail("Vance-01 name/role");
if (AGENTS["kora-02"].name !== "Kora-02" || AGENTS["kora-02"].role !== "VISITOR") fail("Kora-02 name/role");
if (AGENTS["cipher-03"].name !== "Cipher-03" || AGENTS["cipher-03"].role !== "PROBLEMER") fail("Cipher-03 name/role");
if (AGENTS["torin-04"].name !== "Torin-04" || AGENTS["torin-04"].role !== "DEV") fail("Torin-04 name/role");
if (AGENTS["nyx-05"].name !== "Nyx-05" || AGENTS["nyx-05"].role !== "DEV") fail("Nyx-05 name/role");

// Transitions
if (!canTransition("QUEUED", "ASSIGNED")) fail("QUEUED->ASSIGNED");
if (!canTransition("IN_REVIEW", "ISSUE_OPEN")) fail("IN_REVIEW->ISSUE_OPEN");
if (!canTransition("ISSUE_OPEN", "FIXED")) fail("ISSUE_OPEN->FIXED");
if (!canTransition("FIXED", "IN_REVIEW")) fail("FIXED->IN_REVIEW");
if (canTransition("QUEUED", "DONE")) fail("QUEUED->DONE must be illegal");

// Ready task goes to a developer; the Lead never gets build work
const base: Task[] = [
  { id: "t1", title: "schema", dependsOn: [], status: "DONE", developer: "torin-04", reviewer: null, fixer: null, qualityScore: 90 },
  { id: "t2", title: "rules", dependsOn: ["t1"], status: "QUEUED", developer: null, reviewer: null, fixer: null, qualityScore: null },
];
const d1 = superviseOnce(base, DEFAULT_CONFIG);
if (!has(d1, (d) => d.kind === "ASSIGN" && d.taskId === "t2" && (d.agent === "torin-04" || d.agent === "nyx-05"))) fail("ready task to developer");
if (has(d1, (d) => d.agent === "vance-01" && d.kind !== "IDLE_REPORT")) fail("lead must not get work");

// Quality gate reopens to Cipher-03
const low: Task[] = [{ id: "t1", title: "x", dependsOn: [], status: "DONE", developer: "torin-04", reviewer: null, fixer: null, qualityScore: 40 }];
if (!has(superviseOnce(low, DEFAULT_CONFIG), (d) => d.kind === "REOPEN" && d.agent === "cipher-03")) fail("low quality reopen");

// Review to Kora-02, issue to Cipher-03
const review: Task[] = [
  { id: "t3", title: "x", dependsOn: [], status: "IN_REVIEW", developer: "nyx-05", reviewer: null, fixer: null, qualityScore: null },
  { id: "t4", title: "y", dependsOn: [], status: "ISSUE_OPEN", developer: "torin-04", reviewer: null, fixer: null, qualityScore: null },
];
const d3 = superviseOnce(review, DEFAULT_CONFIG);
if (!has(d3, (d) => d.kind === "REVIEW" && d.agent === "kora-02")) fail("review to Kora-02");
if (!has(d3, (d) => d.kind === "ASSIGN_FIX" && d.agent === "cipher-03")) fail("issue to Cipher-03");

// Gate off: nothing assigned
if (has(superviseOnce(base, { ...DEFAULT_CONFIG, autoActivate: false }), (d) => d.kind === "ASSIGN")) fail("assigned with gate off");

// Full lifecycle through applyDecision
let s: Task[] = [{ id: "t9", title: "z", dependsOn: [], status: "QUEUED", developer: null, reviewer: null, fixer: null, qualityScore: null }];
s = applyDecision(s, { kind: "ASSIGN", taskId: "t9", agent: "torin-04", reason: "" });
s = applyDecision(s, { kind: "REVIEW", taskId: "t9", agent: "kora-02", reason: "" });
s = applyDecision(s, { kind: "REOPEN", taskId: "t9", agent: "cipher-03", reason: "" });
if (s[0].status !== "ISSUE_OPEN") fail("expected ISSUE_OPEN");
s = applyDecision(s, { kind: "ASSIGN_FIX", taskId: "t9", agent: "cipher-03", reason: "" });
if (s[0].status !== "ISSUE_OPEN") fail("fix assignment keeps ISSUE_OPEN until fixed");
let threw = false;
try { applyDecision(s, { kind: "ASSIGN", taskId: "t9", agent: "nyx-05", reason: "" }); } catch { threw = true; }
if (!threw) fail("illegal ISSUE_OPEN->ASSIGNED must throw");

// Comms logging
const ts = "2026-12-08T18:30:00.000Z";
const comms = decisionsToComms(d3, ts, "c1");
if (comms.length !== d3.length) fail("one comms event per decision");
if (!comms.some((e) => e.kind === "BUG" && e.to === "cipher-03")) fail("bug event to Cipher-03");
if (!comms.some((e) => e.kind === "HANDOFF" && e.to === "kora-02")) fail("handoff event to Kora-02");
if (comms.some((e) => e.ts !== ts)) fail("timestamps must come from the caller");
let log = appendComms([], comms, 3);
if (log.length > 3) fail("cap not enforced");
const mine = filterComms(comms, "cipher-03");
if (!mine.every((e) => e.from === "cipher-03" || e.to === "cipher-03")) fail("filter by agent");
if (filterComms(comms, "").length !== comms.length) fail("empty filter returns all");

// ---- WWW exit gate and visa protocol ----
const T0 = "2026-12-08T18:00:00.000Z";
let vs: WwwVisa[] = [];
let r = requestClearance(vs, { id: "v1", agent: "torin-04", type: "WEB_RECON", destination: "open web research", ttlSeconds: 600 }, T0);
vs = r.visas;
if (vs[0].status !== "REQUESTED") fail("visa starts REQUESTED");
if (!r.events.some((e) => e.kind === "CLEARANCE" && e.to === "governance")) fail("request event to Governance");

// Cannot cross before both clearances
let refused = false;
try { crossBorder(vs, "v1", T0); } catch { refused = true; }
if (!refused) fail("crossing without GRANTED must throw");

// Military cannot grant before Governance
refused = false;
try { militaryAudit(vs, "v1", true, T0); } catch { refused = true; }
if (!refused) fail("military grant before governance must throw");

r = governanceApprove(vs, "v1", T0); vs = r.visas;
if (vs[0].status !== "GOV_CLEARED") fail("governance clears");
r = militaryAudit(vs, "v1", true, T0); vs = r.visas;
if (vs[0].status !== "GRANTED") fail("military grants");
if (gateStatus(vs) !== "OPEN") fail("gate open while granted");

r = crossBorder(vs, "v1", T0); vs = r.visas;
if (vs[0].status !== "ACTIVE" || vs[0].expiresAt !== "2026-12-08T18:10:00.000Z") fail("TTL starts at crossing");
if (!r.events.some((e) => e.kind === "BORDER")) fail("border crossing event");
if (remainingSeconds(vs[0], "2026-12-08T18:05:00.000Z") !== 300) fail("remaining 300s at half time");
if (activeSessions(vs, "2026-12-08T18:05:00.000Z")[0].remainingSeconds !== 300) fail("active session remaining");

// Sweep before expiry leaves it ACTIVE; after expiry marks EXPIRED with an event
if (sweepVisas(vs, "2026-12-08T18:09:59.000Z").visas[0].status !== "ACTIVE") fail("not expired early");
const swept = sweepVisas(vs, "2026-12-08T18:10:00.000Z");
if (swept.visas[0].status !== "EXPIRED") fail("expired at TTL");
if (!swept.events.some((e) => e.kind === "EXPIRY")) fail("expiry event");
if (gateStatus(swept.visas) !== "SECURED") fail("gate secured after expiry");

// Return to base path
let vb: WwwVisa[] = [];
vb = requestClearance(vb, { id: "v2", agent: "nyx-05", type: "WEB_RECON", destination: "docs site", ttlSeconds: 900 }, T0).visas;
vb = governanceApprove(vb, "v2", T0).visas;
vb = militaryAudit(vb, "v2", true, T0).visas;
vb = crossBorder(vb, "v2", T0).visas;
const rb = returnToBase(vb, "v2", "2026-12-08T18:03:00.000Z");
if (rb.visas[0].status !== "RETURNED") fail("return to base");
if (!rb.events.some((e) => e.kind === "RETURN" && e.to === "vance-01")) fail("return event to Lead");

// Recall path on a fresh ACTIVE visa
let vr: WwwVisa[] = requestClearance([], { id: "v8", agent: "cipher-03", type: "WEB_RECON", destination: "threat feed", ttlSeconds: 600 }, T0).visas;
vr = governanceApprove(vr, "v8", T0).visas;
vr = militaryAudit(vr, "v8", true, T0).visas;
vr = crossBorder(vr, "v8", T0).visas;
const rc = recall(vr, "v8", "military", "threat", "2026-12-08T18:02:00.000Z");
if (rc.visas[0].status !== "RECALLED") fail("recall");
if (!rc.events.some((e) => e.kind === "RECALL")) fail("recall event");

// Denial by Military at audit
let vd: WwwVisa[] = requestClearance([], { id: "v3", agent: "kora-02", type: "WEB_RECON", destination: "x", ttlSeconds: 300 }, T0).visas;
vd = governanceApprove(vd, "v3", T0).visas;
const dr = militaryAudit(vd, "v3", false, T0, "no mission basis");
if (dr.visas[0].status !== "DENIED") fail("military denial");

// API bridge: station required, must be a different agent
let refusedBridge = false;
try { requestClearance([], { id: "v4", agent: "torin-04", type: "API_BRIDGE", destination: "Raspberry Pi", ttlSeconds: 1200 }, T0); } catch { refusedBridge = true; }
if (!refusedBridge) fail("API bridge needs a station");
refusedBridge = false;
try { requestClearance([], { id: "v4", agent: "torin-04", type: "API_BRIDGE", destination: "Raspberry Pi", ttlSeconds: 1200, nodeStation: "torin-04" }, T0); } catch { refusedBridge = true; }
if (!refusedBridge) fail("station must differ from holder");
const br = requestClearance([], { id: "v5", agent: "torin-04", type: "API_BRIDGE", destination: "Raspberry Pi", ttlSeconds: 1200, nodeStation: "nyx-05" }, T0);
if (br.visas[0].nodeStation !== "nyx-05") fail("station recorded");

// TTL bounds and one open visa per agent
let badTtl = false;
try { requestClearance([], { id: "v6", agent: "torin-04", type: "WEB_RECON", destination: "x", ttlSeconds: 60 }, T0); } catch { badTtl = true; }
if (!badTtl) fail("ttl below minimum must throw");
let dup = false;
try { requestClearance(vs.slice(0, 1), { id: "v7", agent: "torin-04", type: "WEB_RECON", destination: "x", ttlSeconds: 600 }, T0); } catch { dup = true; }
if (!dup) fail("second open visa for same agent must throw");

console.log("cyber-city supervisor tests passed");
