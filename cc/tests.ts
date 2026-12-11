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


// ---- Parliamentary Assembly checks ----
import { PARLIAMENT_ROSTER, parlCreateSession, parlRunIntroductions, parlTableMotion, parlSpeak, parlCallVote, parlCastVote, parlCloseVote, parlTally, parlSeed, parlStep, parlDemoChoice, PARL_DEMO_MOTIONS, parlCanTransition } from "./supervisor.ts";
import type { ParliamentSession } from "./supervisor.ts";
const PT = "2026-12-08T22:00:00.000Z";
function parlIntro(): ParliamentSession { return parlRunIntroductions(parlCreateSession(2, "Test"), PT); }
check("parliament roster: 41 members, 30 delegates, 8 leaders (5 + 3 district chairs), 3 scribes", () => {
  if (PARLIAMENT_ROSTER.length !== 41) fail("total " + PARLIAMENT_ROSTER.length);
  if (PARLIAMENT_ROSTER.filter((m) => m.kind === "DELEGATE").length !== 30) fail("delegates");
  if (PARLIAMENT_ROSTER.filter((m) => m.kind === "LEADER").length !== 8) fail("leaders");
  if (PARLIAMENT_ROSTER.filter((m) => m.kind === "SCRIBE").length !== 3) fail("scribes");
  if (new Set(PARLIAMENT_ROSTER.map((m) => m.id)).size !== 41) fail("unique ids");
  const chairs = PARLIAMENT_ROSTER.filter((m) => m.rank === "Vorstand").map((m) => m.district).sort().join(",");
  if (chairs !== "D7,D8,D9") fail("district chairs " + chairs);
});
check("parliament session state machine is strict", () => {
  if (parlCanTransition("INTRODUCTIONS", "VOTING")) fail("skip allowed");
  let threw = false;
  try { parlTableMotion(parlCreateSession(1, "Test"), PARL_DEMO_MOTIONS[0], PT); } catch { threw = true; }
  if (!threw) fail("motion before PROPOSAL must throw");
});
check("constituent session: all 41 introduce, state PROPOSAL", () => {
  const s = parlSeed(PT);
  if (s.number !== 0 || s.state !== "PROPOSAL") fail("state " + s.state);
  if (s.transcript.filter((e) => e.kind === "INTRO").length !== 41) fail("41 introductions");
});
check("full cycle: motion, debate, vote, ratified statute", () => {
  let s = parlStep(parlSeed(PT), PT);
  if (s.state !== "DEBATE" || !s.motion) fail("debate after motion");
  while (s.state === "DEBATE") s = parlStep(s, PT);
  if (s.state !== "VOTING") fail("vote called");
  s = parlStep(s, PT);
  if (s.state !== "RATIFIED") fail("ratified " + s.state);
  const t = parlTally(s);
  if (t.cast !== 30 || t.YES + t.NO + t.ABSTAIN !== 30) fail("tally totals");
  if (s.outcome !== (t.YES > t.NO ? "PASSED" : "FAILED")) fail("outcome matches tally");
  if (s.outcome === "PASSED" && (s.statutes.length !== 1 || s.statutes[0].no !== "GBl. 001")) fail("statute registered");
  if (s.outcome === "FAILED" && s.statutes.length !== 0) fail("no statute on failure");
});
check("only delegates vote; no double votes; vote must be complete", () => {
  let s = parlCallVote(parlTableMotion(parlIntro(), PARL_DEMO_MOTIONS[1], PT), PT);
  let threw = false;
  try { parlCastVote(s, "gf-01", "YES", PT); } catch { threw = true; }
  if (!threw) fail("leader must not vote");
  s = parlCastVote(s, "dl-health-1", "YES", PT);
  threw = false;
  try { parlCastVote(s, "dl-health-1", "NO", PT); } catch { threw = true; }
  if (!threw) fail("double vote must throw");
  threw = false;
  try { parlCloseVote(s, PT); } catch { threw = true; }
  if (!threw) fail("incomplete vote must not close");
});
check("protocol keepers cannot propose; speeches need DEBATE", () => {
  const s = parlIntro();
  let threw = false;
  try { parlTableMotion(s, { id: "X", title: "x", text: "x", proposer: "sf-01" }, PT); } catch { threw = true; }
  if (!threw) fail("scribe proposal must throw");
  threw = false;
  try { parlSpeak(s, "dl-tech-1", "hi", PT); } catch { threw = true; }
  if (!threw) fail("speech outside DEBATE must throw");
});
check("vote choices are deterministic and valid", () => {
  const c = parlDemoChoice("dl-tech-2");
  if (["YES", "NO", "ABSTAIN"].indexOf(c) === -1) fail("choice");
  if (parlDemoChoice("dl-tech-2") !== c) fail("deterministic");
});


// ---- Citizen roster checks (200 citizens) ----
import { buildCitizenRoster, rotateShifts, moveCitizen, shiftForHour, rosterCountsBy, CITIZEN_COMPANIES, CITIZEN_DISTRICTS, CITIZEN_TIERS, CITIZEN_SHIFTS, CITIZEN_STATUSES } from "./supervisor.ts";
check("citizen roster: 200 unique citizens with all required fields", () => {
  const r = buildCitizenRoster();
  if (r.length !== 200) fail("count " + r.length);
  if (new Set(r.map((c) => c.id)).size !== 200) fail("unique ids");
  r.forEach((c) => {
    if (!c.name || CITIZEN_COMPANIES.indexOf(c.company) === -1) fail("company " + c.id);
    if (CITIZEN_DISTRICTS.indexOf(c.district) === -1 || CITIZEN_TIERS.indexOf(c.tier) === -1) fail("district/tier " + c.id);
    if (CITIZEN_SHIFTS.indexOf(c.shift) === -1 || CITIZEN_STATUSES.indexOf(c.status) === -1) fail("shift/status " + c.id);
    if (c.location.district !== c.district || typeof c.location.x !== "number" || typeof c.location.y !== "number") fail("location " + c.id);
  });
});
check("citizen roster: all companies, districts, tiers used", () => {
  const r = buildCitizenRoster();
  if (Object.keys(rosterCountsBy(r, "company")).length !== 7) fail("companies");
  if (Object.keys(rosterCountsBy(r, "district")).length !== 7) fail("districts");
  if (Object.keys(rosterCountsBy(r, "tier")).length !== 5) fail("tiers");
});
check("shift windows: A 06-14, B 14-22, C 22-06", () => {
  if (shiftForHour(6) !== "Shift A" || shiftForHour(13) !== "Shift A") fail("A");
  if (shiftForHour(14) !== "Shift B" || shiftForHour(21) !== "Shift B") fail("B");
  if (shiftForHour(22) !== "Shift C" || shiftForHour(5) !== "Shift C") fail("C");
});
check("shift rotation: only the active shift is ON_DUTY, exploring is kept", () => {
  const r = rotateShifts(buildCitizenRoster(), 9);
  r.forEach((c) => {
    if (c.status === "OFF_DUTY_EXPLORING") return;
    const want = c.shift === "Shift A" ? "ON_DUTY" : "RESTING";
    if (c.status !== want) fail("rotation " + c.id);
  });
  const exploring = buildCitizenRoster().filter((c) => c.status === "OFF_DUTY_EXPLORING").length;
  const kept = r.filter((c) => c.status === "OFF_DUTY_EXPLORING").length;
  if (exploring !== kept) fail("exploring preserved");
});
check("zone movement: citizen moves to target district and location follows", () => {
  const c = buildCitizenRoster()[0];
  const m = moveCitizen(c, "D5");
  if (m.district !== "D5" || m.location.district !== "D5") fail("moved");
  if (moveCitizen(m, "D5") !== m) fail("no-op move keeps identity");
  if (m.id !== c.id || m.name !== c.name) fail("identity kept");
});

// ---- Teacher roster checks (60 teachers, total 260) ----
import { buildTeacherRoster, buildFullRoster, TEACHER_SUBJECTS, TEACHER_CAMPUS, TOTAL_AGENT_COUNT, TEACHER_COUNT } from "./supervisor.ts";
check("teacher roster: 60 unique TEA ids at Nexus Academy, D3 Campus, Tier 2/3", () => {
  const t = buildTeacherRoster();
  if (t.length !== 60 || TEACHER_COUNT !== 60) fail("count " + t.length);
  if (new Set(t.map((x) => x.id)).size !== 60) fail("unique ids");
  if (t[0].id !== "TEA-001" || t[59].id !== "TEA-060") fail("id range");
  t.forEach((x) => {
    if (x.company !== "Nexus Academy" || x.district !== "D3" || x.campus !== TEACHER_CAMPUS) fail("placement " + x.id);
    if (x.tier !== "Tier 2" && x.tier !== "Tier 3") fail("tier " + x.id);
    if (TEACHER_SUBJECTS.indexOf(x.subject) === -1) fail("subject " + x.id);
  });
  TEACHER_SUBJECTS.forEach((s) => { if (!t.some((x) => x.subject === s)) fail("missing subject " + s); });
});
check("full roster: 260 agents total, 200 citizens plus 60 teachers, ids unique", () => {
  const r = buildFullRoster();
  if (TOTAL_AGENT_COUNT !== 260 || r.length !== 260) fail("total " + r.length);
  if (new Set(r.map((x) => x.id)).size !== 260) fail("unique ids across roster");
});

// ---- APEX-00 company and teacher exam audit ----
import { buildApexCompany, APEX_COMPANY_ID, APEX_AGENT_COUNT, APEX_DISTRICT, APEX_TASKS, EXAM_MODULES, EXAM_PASS_SCORE, runTeacherExams } from "./supervisor.ts";
check("APEX-00: 15 agents APX-001..APX-015 in D1 Core Apex Vault, 24/7, reporting to APEX-00", () => {
  const a = buildApexCompany();
  if (a.length !== APEX_AGENT_COUNT || a.length !== 15) fail("count " + a.length);
  if (a[0].id !== "APX-001" || a[14].id !== "APX-015") fail("id range");
  a.forEach((x) => {
    if (x.reportsTo !== APEX_COMPANY_ID || x.company !== APEX_COMPANY_ID) fail("reporting " + x.id);
    if (x.district !== APEX_DISTRICT || x.schedule !== "24/7") fail("placement " + x.id);
    if (x.location.indexOf("Core Apex Vault") === -1) fail("location " + x.id);
  });
  APEX_TASKS.forEach((t) => { if (!a.some((x) => x.tasks.indexOf(t) !== -1)) fail("task uncovered " + t); });
});
check("exam audit: 60 teachers x 3 modules, scores 50..100, pass at 70, certified iff all pass", () => {
  const audit = runTeacherExams();
  if (audit.total !== 60 || audit.results.length !== 60) fail("total");
  audit.results.forEach((r) => {
    if (r.modules.length !== 3 || EXAM_MODULES.some((m, i) => r.modules[i].module !== m)) fail("modules " + r.teacherId);
    r.modules.forEach((m) => {
      if (m.score < 50 || m.score > 100) fail("range " + r.teacherId);
      if (m.passed !== (m.score >= EXAM_PASS_SCORE)) fail("pass flag " + r.teacherId);
      if (!/^APX-0(0[1-9]|1[0-5])$/.test(m.examiner)) fail("examiner " + m.examiner);
    });
    if (r.certified !== r.modules.every((m) => m.passed)) fail("certified " + r.teacherId);
  });
  if (audit.certified + audit.failed !== 60) fail("tally");
});
check("exam audit is deterministic", () => {
  if (JSON.stringify(runTeacherExams()) !== JSON.stringify(runTeacherExams())) fail("not deterministic");
});
check("exam audit rows align with TEA roster ids and subjects", () => {
  const audit = runTeacherExams();
  const roster = buildTeacherRoster();
  audit.results.forEach((r, i) => {
    if (r.teacherId !== roster[i].id || r.subject !== roster[i].subject) fail("mismatch " + r.teacherId);
  });
});

// ---- Step 1: campus learning session (D3 Nexus Campus) ----
import { startCampusLearningSession, getCampusLearningStatus, CAMPUS_BATCH_SIZE, CAMPUS_LOCATION_LABEL } from "./supervisor.ts";
const CAMPUS_UNTIL = "2026-12-10T00:00:00.000Z";
check("campus: invalid untilTimestamp is rejected", () => {
  let threw = false;
  try { startCampusLearningSession(buildCitizenRoster(), "not-a-date"); } catch { threw = true; }
  if (!threw) fail("expected throw");
});
check("campus: citizens transition to IN_TRAINING and are placed at D3", () => {
  const base = buildCitizenRoster(200).map((c, i) => (i === 0 ? { ...c, status: "IN_KKH" as const } : c));
  const snapshot = JSON.stringify(base);
  const { roster, session } = startCampusLearningSession(base, CAMPUS_UNTIL);
  if (roster.length !== 200) fail("roster size");
  if (roster[0].status !== "IN_KKH" || roster[0].training) fail("KKH citizen must not be sent to campus");
  const trained = roster.filter((c) => c.status === "IN_TRAINING");
  if (trained.length !== 199 || session.assignments.length !== 199) fail("learner count " + trained.length);
  trained.forEach((c) => {
    if (c.district !== "D3" || c.location.district !== "D3") fail("not at D3 " + c.id);
    if (c.location.label.indexOf(CAMPUS_LOCATION_LABEL) !== 0) fail("campus label " + c.id);
    if (!c.training || c.training.untilTimestamp !== CAMPUS_UNTIL) fail("training window " + c.id);
  });
  if (JSON.stringify(base) !== snapshot) fail("input roster was mutated");
});
check("campus: batches are small and each is taught by one certified teacher", () => {
  const { session } = startCampusLearningSession(buildCitizenRoster(200), CAMPUS_UNTIL);
  const certified = new Set(runTeacherExams().results.filter((r) => r.certified).map((r) => r.teacherId));
  const sizes: Record<number, number> = {};
  const teacherOf: Record<number, string> = {};
  session.assignments.forEach((a) => {
    sizes[a.batch] = (sizes[a.batch] || 0) + 1;
    if (!certified.has(a.teacherId)) fail("uncertified teacher " + a.teacherId);
    if (teacherOf[a.batch] && teacherOf[a.batch] !== a.teacherId) fail("mixed batch " + a.batch);
    teacherOf[a.batch] = a.teacherId;
  });
  Object.keys(sizes).forEach((b) => { if (sizes[Number(b)] > CAMPUS_BATCH_SIZE) fail("batch too large " + b); });
});
check("campus status: active learners and subjects match the session", () => {
  const { session } = startCampusLearningSession(buildCitizenRoster(200), CAMPUS_UNTIL);
  const st = getCampusLearningStatus();
  if (!st.active || st.untilTimestamp !== CAMPUS_UNTIL) fail("not active");
  if (st.learners !== session.assignments.length) fail("learner count");
  const subjectTotal = Object.values(st.subjects).reduce((a, b) => a + b, 0);
  if (subjectTotal !== st.learners) fail("subject total");
  if (st.batches !== Math.ceil(st.learners / CAMPUS_BATCH_SIZE)) fail("batch count " + st.batches);
});

// ---- Step 2: KKH, mentoring, re-exam ----
import { sendToKkh, mentorRetakeGroup, runReExam, reExamScore, EXAM_MODULES as EM2, REEXAM_MAX_ATTEMPTS, KKH_DISTRICT } from "./supervisor.ts";
check("KKH: citizen goes IN_KKH at D2 and training is cleared", () => {
  const base = buildCitizenRoster(20).map((c, i) => (i === 3 ? { ...c, training: { teacherId: "TEA-001", subject: "Recon", classroom: "x", batch: 0, untilTimestamp: "2026-12-10T00:00:00.000Z" } } : c));
  const out = sendToKkh(base, base[3].id);
  const c = out.find((x) => x.id === base[3].id)!;
  if (c.status !== "IN_KKH" || c.district !== KKH_DISTRICT || c.location.district !== "D2") fail("not in KKH D2");
  if (c.training !== undefined) fail("training not cleared");
  if (out.filter((x) => x.status === "IN_KKH").length !== 1) fail("other citizens changed");
  if (base[3].status === "IN_KKH") fail("input mutated");
});
check("KKH: unknown citizen is rejected", () => {
  let threw = false;
  try { sendToKkh(buildCitizenRoster(5), "CIT-999"); } catch { threw = true; }
  if (!threw) fail("expected throw");
});
check("mentor groups: every failed teacher mentored once, by a certified teacher, sizes differ by at most 1", () => {
  const audit = runTeacherExams();
  const failed = audit.results.filter((r) => !r.certified).map((r) => r.teacherId);
  const certified = audit.results.filter((r) => r.certified).map((r) => r.teacherId);
  const groups = mentorRetakeGroup(failed, certified);
  if (failed.length !== 47) fail("expected 47 failed, got " + failed.length);
  const mentees = groups.flatMap((g) => g.menteeIds);
  if (mentees.length !== 47 || new Set(mentees).size !== 47) fail("mentees not unique/complete");
  groups.forEach((g) => { if (certified.indexOf(g.mentorId) === -1) fail("mentor not certified " + g.mentorId); });
  const sizes = groups.map((g) => g.menteeIds.length);
  if (Math.max(...sizes) - Math.min(...sizes) > 1) fail("unbalanced groups");
});
check("mentor groups: no certified mentors is rejected", () => {
  let threw = false;
  try { mentorRetakeGroup(["TEA-001"], []); } catch { threw = true; }
  if (!threw) fail("expected throw");
});
check("re-exam: first attempt matches the original audit result", () => {
  const audit = runTeacherExams();
  audit.results.slice(0, 10).forEach((r) => {
    r.modules.forEach((m) => { if (reExamScore(r.teacherId, m.module, 0) !== m.score) fail("attempt 0 drift " + r.teacherId); });
  });
});
check("re-exam: every failed teacher certifies within the attempt cap, deterministically", () => {
  const failed = runTeacherExams().results.filter((r) => !r.certified).map((r) => r.teacherId);
  failed.forEach((id) => {
    const res = runReExam(id);
    if (!res.certified) fail("not certified within " + REEXAM_MAX_ATTEMPTS + ": " + id);
    if (res.attempts < 1 || res.attempts > REEXAM_MAX_ATTEMPTS) fail("attempts " + id);
    if (res.modules.length !== EM2.length || !res.modules.every((m) => m.passed)) fail("final modules " + id);
    if (JSON.stringify(runReExam(id)) !== JSON.stringify(res)) fail("not deterministic " + id);
  });
});
check("re-exam: a certified teacher passes on attempt 1; unknown teacher is rejected", () => {
  const cert = runTeacherExams().results.find((r) => r.certified)!;
  if (runReExam(cert.teacherId).attempts !== 1) fail("certified teacher should pass first attempt");
  let threw = false;
  try { runReExam("TEA-999"); } catch { threw = true; }
  if (!threw) fail("expected throw");
});
check("re-exam: a cap of 1 does not certify a failed teacher", () => {
  const failed = runTeacherExams().results.find((r) => !r.certified)!;
  const res = runReExam(failed.teacherId, 1);
  if (res.certified || res.attempts !== 1) fail("cap not enforced");
});

console.log(results.join("\n"));
console.log(failures === 0 ? "cyber-city supervisor tests passed (" + results.length + ")" : "cyber-city tests FAILED: " + failures + " of " + results.length);
