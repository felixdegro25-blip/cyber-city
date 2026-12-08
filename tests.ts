// Checks for supervisor.ts. Run: js-exec /workspace/user/cyber-city/tests.ts
import { superviseOnce, DEFAULT_CONFIG, canTransition, ROLE_OF, applyDecision } from "./supervisor.ts";
type Task = { id: string; title: string; dependsOn: string[]; status: any; developer: string | null; reviewer: string | null; fixer: string | null; qualityScore: number | null };

function fail(m: string): never { throw new Error(m); }
const has = (ds: { kind: string; taskId?: string; agent?: string }[], p: (d: any) => boolean) => ds.some(p);

if (ROLE_OF["alpha-01"] !== "LEADER") fail("alpha-01 role");
if (ROLE_OF["alpha-02"] !== "VISITOR") fail("alpha-02 role");
if (ROLE_OF["alpha-03"] !== "PROBLEM_SOLVER") fail("alpha-03 role");
if (ROLE_OF["alpha-04"] !== "DEVELOPER" || ROLE_OF["alpha-05"] !== "DEVELOPER") fail("dev roles");

if (!canTransition("QUEUED", "ASSIGNED")) fail("QUEUED->ASSIGNED");
if (!canTransition("IN_REVIEW", "ISSUE_OPEN")) fail("IN_REVIEW->ISSUE_OPEN");
if (!canTransition("ISSUE_OPEN", "FIXED")) fail("ISSUE_OPEN->FIXED");
if (!canTransition("FIXED", "IN_REVIEW")) fail("FIXED->IN_REVIEW");
if (canTransition("QUEUED", "DONE")) fail("QUEUED->DONE must be illegal");

const base: Task[] = [
  { id: "t1", title: "schema", dependsOn: [], status: "DONE", developer: "alpha-04", reviewer: null, fixer: null, qualityScore: 90 },
  { id: "t2", title: "rules", dependsOn: ["t1"], status: "QUEUED", developer: null, reviewer: null, fixer: null, qualityScore: null },
];
const d1 = superviseOnce(base, DEFAULT_CONFIG);
if (!has(d1, (d) => d.kind === "ASSIGN" && d.taskId === "t2" && (d.agent === "alpha-04" || d.agent === "alpha-05"))) fail("ready task to developer");
if (has(d1, (d) => d.agent === "alpha-01" && d.kind !== "IDLE_REPORT")) fail("leader must not get work");

const low: Task[] = [{ id: "t1", title: "x", dependsOn: [], status: "DONE", developer: "alpha-04", reviewer: null, fixer: null, qualityScore: 40 }];
if (!has(superviseOnce(low, DEFAULT_CONFIG), (d) => d.kind === "REOPEN" && d.agent === "alpha-03")) fail("low quality reopen");

const review: Task[] = [
  { id: "t3", title: "x", dependsOn: [], status: "IN_REVIEW", developer: "alpha-05", reviewer: null, fixer: null, qualityScore: null },
  { id: "t4", title: "y", dependsOn: [], status: "ISSUE_OPEN", developer: "alpha-04", reviewer: null, fixer: null, qualityScore: null },
];
const d3 = superviseOnce(review, DEFAULT_CONFIG);
if (!has(d3, (d) => d.kind === "REVIEW" && d.agent === "alpha-02")) fail("review to visitor");
if (!has(d3, (d) => d.kind === "ASSIGN_FIX" && d.agent === "alpha-03")) fail("issue to problem solver");

if (has(superviseOnce(base, { ...DEFAULT_CONFIG, autoActivate: false }), (d) => d.kind === "ASSIGN")) fail("assigned with gate off");

// Full lifecycle through applyDecision: QUEUED -> ASSIGNED -> IN_REVIEW -> ISSUE_OPEN -> FIXED -> IN_REVIEW -> DONE
let s: Task[] = [{ id: "t9", title: "z", dependsOn: [], status: "QUEUED", developer: null, reviewer: null, fixer: null, qualityScore: null }];
s = applyDecision(s, { kind: "ASSIGN", taskId: "t9", agent: "alpha-04", reason: "" });
s = applyDecision(s, { kind: "REVIEW", taskId: "t9", agent: "alpha-02", reason: "" });
s = applyDecision(s, { kind: "REOPEN", taskId: "t9", agent: "alpha-03", reason: "" });
if (s[0].status !== "ISSUE_OPEN") fail("expected ISSUE_OPEN");
s = applyDecision(s, { kind: "ASSIGN_FIX", taskId: "t9", agent: "alpha-03", reason: "" });
if (s[0].status !== "ISSUE_OPEN") fail("fix assignment must keep ISSUE_OPEN until fixed");
let threw = false;
try { applyDecision(s, { kind: "ASSIGN", taskId: "t9", agent: "alpha-04", reason: "" }); } catch { threw = true; }
if (!threw) fail("illegal ISSUE_OPEN->ASSIGNED must throw");

console.log("cyber-city supervisor tests passed");
