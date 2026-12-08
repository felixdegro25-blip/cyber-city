// Checks for supervisor.ts. Run: js-exec tests.ts
import { superviseOnce, DEFAULT_CONFIG, canTransition, AGENTS, applyDecision, decisionsToComms, appendComms, filterComms } from "./supervisor.ts";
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
const log = appendComms([], comms, 3);
if (log.length > 3) fail("cap not enforced");
const mine = filterComms(comms, "cipher-03");
if (!mine.every((e) => e.from === "cipher-03" || e.to === "cipher-03")) fail("filter by agent");
if (filterComms(comms, "").length !== comms.length) fail("empty filter returns all");

console.log("cyber-city supervisor tests passed");
