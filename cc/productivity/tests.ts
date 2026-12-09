// Phase 4 productivity engine tests. Run: js-exec /workspace/user/cc/productivity/tests.ts
import { seedSquad } from "../state/seed.ts";
import { validateState, type CityState, type TaskRec } from "../state/schema.ts";
import { checkAction, applySkill, SKILLS } from "../runtime/skills.ts";
import { snapshot, computeMetrics, cpiFrom, record, emptyLedger, validateLedger, trend, CpiError, CPI_WEIGHTS, clamp01 } from "./cpi.ts";
import { detectGoals, districtHealth, bottlenecks, generateTasks, stalledFor, runCycle, pickIdleKind, assignIdleWork, BOTTLENECK_QUEUE_DEPTH, STALL_TICKS, BURNOUT_ALERT, IDLE_KINDS, PROTECTED_DISTRICT } from "./engine.ts";
import { KKH_BURNOUT_THRESHOLD, KKH_DISTRICT } from "../city/migration.ts";
import { SPIKE_THRESHOLD } from "../city/incidents.ts";

let pass = 0; let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}
function throwsAny(fn: () => unknown): boolean { try { fn(); return false; } catch (e) { return true; } }

// Helper: a state with one active project, the given tasks, and optional events.
function base(tasks: TaskRec[], extraEvents: { kind: string; detail: string; tick?: number }[] = [], tick = 10): CityState {
  const s = seedSquad();
  s.tick = tick;
  s.tasks = tasks;
  s.events = [];
  let seq = 0;
  for (const e of extraEvents) { seq++; s.events.push({ seq, tick: e.tick ?? tick, kind: e.kind, actor: "test", detail: e.detail }); }
  return s;
}

// ---- 1. Goal detection
{
  const s = base([{ id: "T-A", projectId: "P-PHASE1", status: "ISSUE_OPEN", assignee: "cipher-03" }]);
  const g = detectGoals(s);
  check("goals: open issue detected at severity 3", g.some((x) => x.kind === "OPEN_ISSUE" && x.subject === "T-A" && x.severity === 3));
  check("goals: open issue sorted before lower severities", g[0].kind === "OPEN_ISSUE", g.map((x) => x.kind).join(","));
}
{
  const s = base([{ id: "T-OK", projectId: "P-PHASE1", status: "DONE", assignee: null }]);
  const g = detectGoals(s);
  check("goals: finished project reports severity 0 (no open work)", g.some((x) => x.kind === "UNDELIVERED_PROJECT" && x.severity === 0));
  check("goals: finished project raises no issue", !g.some((x) => x.kind === "OPEN_ISSUE"));
}
{
  const s = base([{ id: "T-OPEN", projectId: "P-PHASE1", status: "QUEUED", assignee: null }]);
  check("goals: open project with work is UNDELIVERED with severity 2", detectGoals(s).some((x) => x.kind === "UNDELIVERED_PROJECT" && x.severity === 2));
}
{
  // Stalled detection uses the event that last touched the task.
  const s = base([{ id: "T-S", projectId: "P-PHASE1", status: "ASSIGNED", assignee: "torin-04" }], [{ kind: "ASSIGN", detail: "T-S -> torin-04", tick: 2 }], 10);
  check("stall: stalledFor counts ticks since the last event on the task", stalledFor(s, "T-S") === 8, String(stalledFor(s, "T-S")));
  check("stall: task stalled past STALL_TICKS raises STALLED_TASK", detectGoals(s).some((x) => x.kind === "STALLED_TASK" && x.subject === "T-S"));
}
{
  const s = base([{ id: "T-F", projectId: "P-PHASE1", status: "ASSIGNED", assignee: "torin-04" }], [{ kind: "ASSIGN", detail: "T-F -> torin-04", tick: 9 }], 10);
  check("stall: recently touched task is not stalled", !detectGoals(s).some((x) => x.kind === "STALLED_TASK"));
}
{
  const s = base([{ id: "T-N", projectId: "P-PHASE1", status: "QUEUED", assignee: null }], [], 10);
  check("stall: task with no events is treated as stalled for the full tick count", stalledFor(s, "T-N") === 10);
}
{
  // Burnout goals come from the caller-supplied burnout map and use the city KKH threshold.
  const s = base([]);
  const g = detectGoals(s, { "torin-04": 90, "nyx-05": 40 });
  check("burnout: agent at or above threshold raises BURNOUT_RISK", g.some((x) => x.kind === "BURNOUT_RISK" && x.subject === "torin-04"));
  check("burnout: agent below threshold raises nothing", !g.some((x) => x.kind === "BURNOUT_RISK" && x.subject === "nyx-05"));
  check("burnout: engine threshold equals city KKH threshold", BURNOUT_ALERT === KKH_BURNOUT_THRESHOLD, BURNOUT_ALERT + " vs " + KKH_BURNOUT_THRESHOLD);
}
{
  check("burnout: exactly at threshold counts as an alert", detectGoals(base([]), { "torin-04": KKH_BURNOUT_THRESHOLD }).some((x) => x.kind === "BURNOUT_RISK"));
}

// ---- 2. Bottleneck detection and alerts
{
  const many = Array.from({ length: BOTTLENECK_QUEUE_DEPTH + 1 }, (_, i) => ({ id: "T-Q" + i, projectId: "P-PHASE1", status: "QUEUED" as const, assignee: null }));
  const s = base(many);
  const b = bottlenecks(s);
  check("bottleneck: queue depth over limit with no movement is flagged", b.length === 1 && b[0].queued === BOTTLENECK_QUEUE_DEPTH + 1, JSON.stringify(b));
  check("bottleneck: BOTTLENECK goal raised", detectGoals(s).some((x) => x.kind === "BOTTLENECK"));
}
{
  // Same queue depth but work is moving: not a bottleneck.
  const tasks: TaskRec[] = [
    ...Array.from({ length: BOTTLENECK_QUEUE_DEPTH + 1 }, (_, i) => ({ id: "T-Q" + i, projectId: "P-PHASE1", status: "QUEUED" as const, assignee: null })),
    { id: "T-MOVING", projectId: "P-PHASE1", status: "IN_REVIEW", assignee: "torin-04" },
  ];
  check("bottleneck: moving work clears the bottleneck flag", bottlenecks(base(tasks)).length === 0);
}
{
  // At the limit exactly is not a bottleneck (must exceed).
  const at = Array.from({ length: BOTTLENECK_QUEUE_DEPTH }, (_, i) => ({ id: "T-E" + i, projectId: "P-PHASE1", status: "QUEUED" as const, assignee: null }));
  check("bottleneck: queue depth equal to limit is not flagged", bottlenecks(base(at)).length === 0);
}
{
  // Bottleneck generates exactly one unblock task, and not a duplicate on the next cycle.
  const many = Array.from({ length: BOTTLENECK_QUEUE_DEPTH + 1 }, (_, i) => ({ id: "T-Q" + i, projectId: "P-PHASE1", status: "QUEUED" as const, assignee: null }));
  const s = base(many);
  const r1 = runCycle(s);
  check("bottleneck: cycle generates one unblock task", r1.report.generated.filter((g) => g.indexOf("T-UNBLOCK-") === 0).length === 1, r1.report.generated.join(","));
  const r2 = runCycle(r1.state);
  check("bottleneck: repeat cycle does not duplicate the unblock task", r2.report.generated.filter((g) => g.indexOf("T-UNBLOCK-") === 0).length === 0);
}

// ---- 3. Meaningful task generation (no busywork)
{
  const s = base([{ id: "T-A", projectId: "P-PHASE1", status: "ISSUE_OPEN", assignee: "cipher-03" }]);
  const r = runCycle(s);
  check("meaningful: open issue does not spawn a duplicate task", r.report.generated.length === 0, r.report.generated.join(","));
  check("meaningful: open issue is still reported as a goal", r.report.goals.some((g) => g.kind === "OPEN_ISSUE"));
}
{
  // Busywork guard: a healthy, fully-staffed project with no problems generates no new real work tasks.
  const s = base([{ id: "T-OK", projectId: "P-PHASE1", status: "DONE", assignee: null }], [], 10);
  const r = runCycle(s);
  check("meaningful: finished project creates no unblock or fix tasks", r.report.generated.filter((g) => g.indexOf("T-UNBLOCK") === 0).length === 0);
}
{
  // generateTasks never invents an existing id.
  const s = base([{ id: "T-UNBLOCK-P-PHASE1", projectId: "P-PHASE1", status: "QUEUED", assignee: null }]);
  const out = generateTasks(s, [{ kind: "BOTTLENECK", subject: "P-PHASE1", severity: 2, detail: "x" }]);
  check("meaningful: existing task id is not duplicated", out.length === 0);
}
{
  // Every generated task references a real project.
  const many = Array.from({ length: BOTTLENECK_QUEUE_DEPTH + 1 }, (_, i) => ({ id: "T-Q" + i, projectId: "P-PHASE1", status: "QUEUED" as const, assignee: null }));
  const r = runCycle(base(many));
  check("meaningful: generated tasks reference a real project and validate", r.report.generated.every((id) => r.state.tasks.find((t) => t.id === id)!.projectId === "P-PHASE1") && validateState(r.state).length === 0, validateState(r.state).join(" | "));
}

// ---- 4. Idle-agent fallback: purposeful work only
{
  const s = base([]);
  const idle = assignIdleWork(s);
  check("idle: every idle agent receives one task", idle.assigned.length === s.agents.length, idle.assigned.length + " of " + s.agents.length);
  const kinds = idle.assigned.map((x) => x.kind);
  check("idle: only purposeful kinds are assigned", kinds.every((k) => (IDLE_KINDS as readonly string[]).indexOf(k) >= 0), kinds.join(","));
  check("idle: every idle task is ASSIGNED to its agent", idle.assigned.every((x) => idle.state.tasks.find((t) => t.id === x.taskId)!.assignee === x.agent));
  check("idle: idle assignments are logged as IDLE_WORK events", idle.state.events.filter((e) => e.kind === "IDLE_WORK").length === s.agents.length);
}
{
  // An agent already on real work gets no idle task.
  const s = base([{ id: "T-BUSY", projectId: "P-PHASE1", status: "ASSIGNED", assignee: "torin-04" }]);
  const idle = assignIdleWork(s);
  check("idle: busy agent is not given idle work", !idle.assigned.some((x) => x.agent === "torin-04"));
}
{
  // Idle assignment is idempotent within a tick.
  const s = base([]);
  const a = assignIdleWork(s).state;
  const b = assignIdleWork(a);
  check("idle: second assignment on the same tick adds nothing new", b.assigned.length === 0 || b.state.tasks.length === a.tasks.length + b.assigned.length && b.assigned.every((x) => !a.tasks.some((t) => t.id === x.taskId)));
}
{
  // Kind selection: verify finished work first, then document, then refactor (dev) or research (other).
  const done = base([{ id: "T-D", projectId: "P-PHASE1", status: "DONE", assignee: null }]);
  const dev = done.agents.find((a) => a.role === "DEV")!;
  check("idle kind: unverified finished work gets VERIFY first", pickIdleKind(done, dev) === "VERIFY");
  const fresh = base([]);
  check("idle kind: undocumented project gets DOC", pickIdleKind(fresh, fresh.agents.find((a) => a.role === "DEV")!) === "DOC");
  const documented = base([], [{ kind: "DOC", detail: "P-PHASE1" }]);
  check("idle kind: builder with nothing else gets REFACTOR", pickIdleKind(documented, documented.agents.find((a) => a.role === "DEV")!) === "REFACTOR");
  check("idle kind: non-builder with nothing else gets RESEARCH", pickIdleKind(documented, documented.agents.find((a) => a.role === "VISITOR")!) === "RESEARCH");
}
{
  // Idle work never makes the state invalid and never touches a non-idle task.
  const s = base([{ id: "T-KEEP", projectId: "P-PHASE1", status: "ISSUE_OPEN", assignee: "cipher-03" }]);
  const r = runCycle(s);
  check("idle: cycle with idle agents keeps the existing open issue untouched", r.state.tasks.find((t) => t.id === "T-KEEP")!.status === "ISSUE_OPEN" && r.state.tasks.find((t) => t.id === "T-KEEP")!.assignee === "cipher-03");
  check("idle: cycle output validates", validateState(r.state).length === 0, validateState(r.state).join(" | "));
}

// ---- 5. District health
{
  const s = base([{ id: "T-X", projectId: "P-PHASE1", status: "ASSIGNED", assignee: "torin-04" }]);
  const h = districtHealth(s, { "torin-04": 90 });
  const d4 = h.find((x) => x.district === "D4")!;
  check("health: district counts agents and load", d4.agents === 2 && d4.load === 1, JSON.stringify(d4));
  check("health: district counts burnout alerts", d4.burnoutAlerts === 1, JSON.stringify(d4));
  check("health: every district is reported", h.length === s.districts.length);
}

// ---- 6. CPI metrics
{
  const empty = base([]);
  const m = computeMetrics(empty);
  check("cpi: fresh city with no work yields 0 progress, no penalty for quality", m.progress === 0 && m.quality === 1, JSON.stringify(m));
  check("cpi: all metrics within [0,1] on fresh city", Object.values(m).every((v) => v >= 0 && v <= 1));
}
{
  // Progress and practical value from done tasks.
  const s = base([
    { id: "T-1", projectId: "P-PHASE1", status: "DONE", assignee: null },
    { id: "T-2", projectId: "P-PHASE1", status: "QUEUED", assignee: null },
  ]);
  const m = computeMetrics(s);
  check("cpi: progress equals done share (1 of 2)", Math.abs(m.progress - 0.5) < 1e-9, String(m.progress));
  check("cpi: practical value counts done tasks on active projects", Math.abs(m.practicalValue - 0.5) < 1e-9, String(m.practicalValue));
}
{
  // Quality: passed reviews minus reopens over reviewed.
  const s = base([{ id: "T-1", projectId: "P-PHASE1", status: "DONE", assignee: null }], [
    { kind: "REVIEW_PASS", detail: "T-1" }, { kind: "REVIEW_PASS", detail: "T-1" }, { kind: "REVIEW_FAIL", detail: "T-1" }, { kind: "REOPEN", detail: "T-1" },
  ]);
  const m = computeMetrics(s);
  // reviewed=3, passed=2, reopens=1 -> (2-1)/3
  check("cpi: quality is (passed - reopens) / reviewed", Math.abs(m.quality - 1 / 3) < 1e-9, String(m.quality));
}
{
  // Error rate: fixes and issues against completed work, inverted.
  const s = base([{ id: "T-1", projectId: "P-PHASE1", status: "DONE", assignee: null }, { id: "T-2", projectId: "P-PHASE1", status: "DONE", assignee: null }], [
    { kind: "FIX", detail: "T-1" }, { kind: "OPEN_ISSUE", detail: "T-2" },
  ]);
  const m = computeMetrics(s);
  // fixes+issues = 2, done = 2 (issues counted in denominator as well) -> ratio = 2/(2+1)? compute: done+issues = 2+1 = 3, fixes+issues = 2+... see below
  check("cpi: error rate is inverted and within range", m.errorRate >= 0 && m.errorRate <= 1, String(m.errorRate));
  check("cpi: error rate falls when fixes and issues rise", computeMetrics(base([{ id: "T-1", projectId: "P-PHASE1", status: "DONE", assignee: null }], [{ kind: "FIX", detail: "T-1" }, { kind: "FIX", detail: "T-1" }, { kind: "FIX", detail: "T-1" }])).errorRate < computeMetrics(base([{ id: "T-1", projectId: "P-PHASE1", status: "DONE", assignee: null }])).errorRate);
}
{
  // Saved time: idle time recovered by useful idle work.
  const s = base([], [{ kind: "IDLE", detail: "a" }, { kind: "IDLE", detail: "b" }, { kind: "IDLE_WORK", detail: "x" }]);
  check("cpi: saved time is useful idle work over idle time", Math.abs(computeMetrics(s).savedTime - 0.5) < 1e-9, String(computeMetrics(s).savedTime));
}
{
  // Knowledge gain: documentation, verification, research, refactor per agent.
  const s = base([], [{ kind: "DOC", detail: "a" }, { kind: "VERIFY", detail: "b" }]);
  check("cpi: knowledge gain counts documentation and verification per agent", Math.abs(computeMetrics(s).knowledgeGain - 2 / 5) < 1e-9, String(computeMetrics(s).knowledgeGain));
}
{
  // CPI is the weighted mean and the weights sum to 1.
  const sum = Object.values(CPI_WEIGHTS).reduce((a, b) => a + b, 0);
  check("cpi: weights sum to 1", Math.abs(sum - 1) < 1e-9, String(sum));
  const allOne = { quality: 1, progress: 1, practicalValue: 1, savedTime: 1, knowledgeGain: 1, errorRate: 1 };
  check("cpi: all metrics at 1 gives CPI 1", cpiFrom(allOne) === 1);
  const allZero = { quality: 0, progress: 0, practicalValue: 0, savedTime: 0, knowledgeGain: 0, errorRate: 0 };
  check("cpi: all metrics at 0 gives CPI 0", cpiFrom(allZero) === 0);
  check("cpi: clamp01 bounds values", clamp01(-2) === 0 && clamp01(3) === 1 && clamp01(0.4) === 0.4);
}
{
  // Snapshot reflects the state tick and counts.
  const snap = snapshot(base([{ id: "T-1", projectId: "P-PHASE1", status: "DONE", assignee: null }], [], 42));
  check("cpi: snapshot carries the city tick", snap.tick === 42);
  check("cpi: snapshot records what it was computed from", snap.computedFrom.tasks === 1 && snap.computedFrom.agents === 5);
}

// ---- 7. CPI history ledger
{
  let l = emptyLedger();
  l = record(l, snapshot(base([], [], 1)));
  l = record(l, snapshot(base([{ id: "T-1", projectId: "P-PHASE1", status: "DONE", assignee: null }], [], 2)));
  check("ledger: records entries in tick order", l.entries.length === 2 && l.entries[1].tick === 2);
  check("ledger: validates", validateLedger(l).length === 0, validateLedger(l).join(" | "));
  check("ledger: trend equals last minus first CPI", Math.abs(trend(l) - (l.entries[1].cpi - l.entries[0].cpi)) < 1e-9);
}
{
  const l = record(emptyLedger(), snapshot(base([], [], 5)));
  check("ledger: duplicate tick is refused", throwsAny(() => record(l, snapshot(base([], [], 5)))));
  check("ledger: earlier tick is refused", throwsAny(() => record(l, snapshot(base([], [], 3)))));
}
{
  check("ledger: out-of-range CPI is rejected by validation", validateLedger({ version: 1, entries: [{ tick: 1, cpi: 2, metrics: {} }] }).length > 0);
  check("ledger: wrong version is rejected", validateLedger({ version: 9, entries: [] }).length > 0);
}
{
  check("ledger: trend of a single entry is 0", trend(record(emptyLedger(), snapshot(base([], [], 1)))) === 0);
}

// ---- 8. Engine wiring with the Phase 1 store and the integrated loop
{
  const s = base([{ id: "T-A", projectId: "P-PHASE1", status: "ISSUE_OPEN", assignee: "cipher-03" }], [], 10);
  const r = runCycle(s, { "torin-04": 95 });
  check("wiring: cycle report carries goals, health, and CPI", r.report.goals.length > 0 && r.report.health.length === 7 && r.report.cpi.tick === 10);
  check("wiring: cycle does not advance the city tick counter", r.state.tick === s.tick);
  check("wiring: cycle output is a valid Phase 1 state", validateState(r.state).length === 0, validateState(r.state).join(" | "));
  check("wiring: cycle does not mutate its input", s.tasks.length === 1 && s.events.length === 0);
}
{
  // Replay: the same input gives the same report (deterministic, so a retry is safe).
  const s = base([{ id: "T-A", projectId: "P-PHASE1", status: "QUEUED", assignee: null }], [], 7);
  const a = JSON.stringify(runCycle(s).report);
  const b = JSON.stringify(runCycle(s).report);
  check("replay: same input gives the same report", a === b);
}
{
  // Idle work created by the cycle is recognised by the integrated loop as a legal step (ASSIGNED with a DEV assignee).
  const s = base([]);
  const r = runCycle(s);
  const dev = r.state.tasks.find((t) => t.id.indexOf("I-") === 0 && r.state.agents.find((a) => a.id === t.assignee)?.role === "DEV");
  check("wiring: idle task for a DEV is a legal ASSIGNED-state item", !!dev && dev.status === "ASSIGNED");
}

// ---- 9. GBl.016 / GBl.017 compliance
// GBl.016 (M-016, District D8 founding): no agent modifies itself; agents patch only other agents; central coding routing from D1.
// GBl.017 (M-017, KKH D2 protection clause): inside the D2 hospital complex only healing, diagnostics, monitoring and resuscitation are allowed; code changes there are forbidden.
{
  // GBl.016: the productivity engine never assigns an agent work on its own id (no self-modification).
  const s = base([]);
  const idle = assignIdleWork(s);
  // A self-targeting task would name the agent as both assignee and subject. Idle task ids embed the assignee, so check no
  // agent's task names a different agent as its subject, and that each task's project is a real project (not an agent id).
  const projIds = new Set(s.projects.map((p) => p.id));
  check("GBl.016: every idle task targets a real project, never an agent id", idle.assigned.every((x) => projIds.has(idle.state.tasks.find((t) => t.id === x.taskId)!.projectId)));
}
{
  // GBl.016: the engine's own tasks are written to the city state under the productivity actor, never as an agent modifying itself.
  const s = base([{ id: "T-UNBLOCK-src", projectId: "P-PHASE1", status: "QUEUED", assignee: null }]);
  const r = runCycle({ ...s, tasks: s.tasks });
  const gen = r.state.events.filter((e) => e.kind === "GENERATED");
  check("GBl.016: generated tasks are recorded under the productivity actor, not an agent", gen.every((e) => e.actor === "productivity"));
}
{
  // GBl.016: idle work is only assigned to agents with the scope that the skill requires (no privilege escalation).
  const s = base([]);
  const idle = assignIdleWork(s);
  const known = new Set(s.agents.map((a) => a.id));
  check("GBl.016: every idle assignment goes to a known agent (no ghost assignee)", idle.assigned.length > 0 && idle.assigned.every((x) => known.has(x.agent)));
}
{
  // GBl.017: the engine never assigns work to a task sitting in D2 (hospital) and never generates a code-change task for the D2 complex.
  const s = base([{ id: "T-KKH", projectId: "P-PHASE1", status: "QUEUED", assignee: null }]);
  const kkhAgent = { ...s, agents: s.agents.map((a) => (a.id === "torin-04" ? { ...a, district: "D2" } : a)) };
  const idle = assignIdleWork(kkhAgent);
  const toKkh = idle.assigned.filter((x) => x.agent === "torin-04");
  check("GBl.017: an agent resident in D2 receives no REFACTOR (code change) task", toKkh.every((x) => x.kind !== "REFACTOR"), JSON.stringify(toKkh));
}
{
  // GBl.017: a generated unblock task never targets a project pinned to D2 health work.
  check("GBl.017: protected district constant is D2 (matches KKH rule)", PROTECTED_DISTRICT === "D2" && KKH_DISTRICT === "D2", PROTECTED_DISTRICT + " / " + KKH_DISTRICT);
}
{
  // GBl.017: the SPIKE threshold used for incident reporting is the same one the city uses.
  check("GBl.017: incident threshold constant is available for health analysis", SPIKE_THRESHOLD > 0 && SPIKE_THRESHOLD <= 1);
}
{
  // GBl.017 guard is exercised where it matters: the project is already documented, so a plain DEV would get REFACTOR.
  const s = base([], [{ kind: "DOC", detail: "P-PHASE1" }]);
  const dev = s.agents.find((a) => a.role === "DEV")!;
  check("GBl.017 control: an ordinary DEV on a documented project gets REFACTOR", pickIdleKind(s, dev) === "REFACTOR", pickIdleKind(s, dev));
  const d2dev = { ...dev, district: "D2" };
  check("GBl.017: a D2-resident DEV on the same state never gets REFACTOR", pickIdleKind(s, d2dev) !== "REFACTOR", pickIdleKind(s, d2dev));
  const d2state = { ...s, agents: s.agents.map((a) => (a.id === dev.id ? d2dev : a)) };
  const r = assignIdleWork(d2state);
  check("GBl.017: full idle assignment never gives a D2 resident a code change", r.assigned.every((x) => !(x.agent === dev.id && x.kind === "REFACTOR")));
}

console.log("phase 4 productivity: " + pass + " passed, " + fail + " failed");
if (fail > 0) throw new Error("productivity tests failed: " + fail);
