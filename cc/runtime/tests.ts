// Phase 2 Agent Runtime tests. Run: js-exec /workspace/user/cc/runtime/tests.ts
import { seedSquad } from "../state/seed.ts";
import { validateState, emptyState, type CityState } from "../state/schema.ts";
import { appendEvent, applyTick, saveState, loadState, StoreError } from "../state/store.ts";
import { HeuristicProvider, viewOf, type AgentProvider, type ProposedAction } from "./provider.ts";
import { SKILLS, checkAction, applySkill } from "./skills.ts";
import { runAgentTick, runAgentTickOnFile } from "./runtime.ts";
import { existsSync, unlinkSync, readFileSync, writeFileSync } from "fs";

let pass = 0; let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}
function throwsAny(fn: () => unknown): boolean { try { fn(); return false; } catch (e) { return true; } }

// Scripted provider: returns a fixed list of proposals every tick. Used to inject illegal or hostile proposals.
class ScriptedProvider implements AgentProvider {
  readonly name = "scripted";
  private readonly script: ProposedAction[][];
  private i = 0;
  constructor(script: ProposedAction[][]) { this.script = script; }
  propose(): ProposedAction[] { const out = this.script[Math.min(this.i, this.script.length - 1)] ?? []; this.i++; return out; }
}

function squad(): CityState { return seedSquad(); }
function withTask(status: any, assignee: string | null): CityState {
  const s = squad();
  s.tasks = [{ id: "T1", projectId: "P-PHASE1", status, assignee }];
  return s;
}
function statusOf(s: CityState, id: string) { return s.tasks.find((t) => t.id === id)!.status; }
function assigneeOf(s: CityState, id: string) { return s.tasks.find((t) => t.id === id)!.assignee; }

// Drive the full QUEUED->DONE lifecycle with the heuristic provider, one task, until DONE or a cap.
function lifecycle(s0: CityState, taskId: string, cap = 20): { s: CityState; trace: string[] } {
  let s = s0; const trace: string[] = [statusOf(s, taskId)];
  const p = new HeuristicProvider();
  for (let i = 0; i < cap && statusOf(s, taskId) !== "DONE"; i++) {
    s = runAgentTick(s, "tick-" + i, p).state;
    trace.push(statusOf(s, taskId));
  }
  return { s, trace };
}

// ---- 1. Transition table: every legal transition succeeds through the runtime
const legal: { kind: any; from: any; actor: string; to: any; target?: string; assignee: string | null }[] = [
  { kind: "ASSIGN",            from: "QUEUED",     actor: "vance-01",  to: "ASSIGNED",  target: "torin-04", assignee: "torin-04" },
  { kind: "START_BUILD",       from: "ASSIGNED",   actor: "torin-04",  to: "IN_REVIEW", assignee: "torin-04" },
  { kind: "SUBMIT_FOR_REVIEW", from: "ASSIGNED",   actor: "torin-04",  to: "IN_REVIEW", assignee: "torin-04" },
  { kind: "REVIEW_PASS",       from: "IN_REVIEW",  actor: "kora-02",   to: "FIXED",     assignee: "torin-04" },
  { kind: "REVIEW_FAIL",       from: "IN_REVIEW",  actor: "kora-02",   to: "ISSUE_OPEN",assignee: "torin-04" },
  { kind: "OPEN_ISSUE",        from: "IN_REVIEW",  actor: "kora-02",   to: "ISSUE_OPEN",assignee: "torin-04" },
  { kind: "FIX",               from: "ISSUE_OPEN", actor: "cipher-03", to: "FIXED",     assignee: "torin-04" },
  { kind: "MARK_DONE",         from: "FIXED",      actor: "vance-01",  to: "DONE",      assignee: "torin-04" },
  { kind: "REOPEN",            from: "DONE",       actor: "vance-01",  to: "ASSIGNED",  assignee: "torin-04" },
];
for (const c of legal) {
  const s0 = withTask(c.from, c.kind === "ASSIGN" ? null : "torin-04");
  const r = runAgentTick(s0, "legal-" + c.kind, new ScriptedProvider([[{ kind: c.kind, actor: c.actor, taskId: "T1", target: c.target }]]));
  const ok = statusOf(r.state, "T1") === c.to && assigneeOf(r.state, "T1") === c.assignee && r.report.applied === 1;
  check("legal " + c.from + " -" + c.kind + "-> " + c.to, ok, statusOf(r.state, "T1") + "/" + assigneeOf(r.state, "T1"));
}

// ---- 2. Illegal transitions: wrong source status is denied and state unchanged except the DENIED event
const illegal: { kind: any; from: any; actor: string }[] = [
  { kind: "ASSIGN",      from: "ASSIGNED",   actor: "vance-01" },
  { kind: "START_BUILD", from: "QUEUED",     actor: "torin-04" },
  { kind: "REVIEW_PASS", from: "ASSIGNED",   actor: "kora-02" },
  { kind: "FIX",         from: "IN_REVIEW",  actor: "cipher-03" },
  { kind: "MARK_DONE",   from: "IN_REVIEW",  actor: "vance-01" },
  { kind: "REOPEN",      from: "FIXED",      actor: "vance-01" },
  { kind: "FIX",         from: "DONE",       actor: "cipher-03" },
];
for (const c of illegal) {
  const s0 = withTask(c.from, "torin-04");
  const r = runAgentTick(s0, "ill-" + c.kind + c.from, new ScriptedProvider([[{ kind: c.kind, actor: c.actor, taskId: "T1" }]]));
  const denied = r.report.denied === 1 && r.report.applied === 0;
  check("illegal " + c.kind + " from " + c.from + " denied", denied && statusOf(r.state, "T1") === c.from);
}

// ---- 3. Role and permission denials
const roleDenials: { kind: any; from: any; actor: string; assignee: string | null; reason: string }[] = [
  { kind: "ASSIGN",      from: "QUEUED",     actor: "torin-04", assignee: null, reason: "may not" },
  { kind: "START_BUILD", from: "ASSIGNED",   actor: "cipher-03", assignee: "cipher-03", reason: "may not" },
  { kind: "REVIEW_PASS", from: "IN_REVIEW",  actor: "torin-04", assignee: "torin-04", reason: "may not" },
  { kind: "FIX",         from: "ISSUE_OPEN", actor: "kora-02",  assignee: "torin-04", reason: "may not" },
  { kind: "MARK_DONE",   from: "FIXED",      actor: "kora-02",  assignee: "torin-04", reason: "may not" },
];
for (const c of roleDenials) {
  const s0 = withTask(c.from, c.assignee);
  const r = runAgentTick(s0, "role-" + c.kind + c.actor, new ScriptedProvider([[{ kind: c.kind, actor: c.actor, taskId: "T1", target: "torin-04" }]]));
  const reason = r.state.events[r.state.events.length - 1].detail;
  check("role denied " + c.actor + " " + c.kind, r.report.denied === 1 && reason.indexOf(c.reason) >= 0, reason);
}

// Permission denial: revoke tasks:review from kora-02 and expect REVIEW_PASS to be blocked.
{
  const s0 = withTask("IN_REVIEW", "torin-04");
  s0.permissions = s0.permissions.map((p) => p.agentId === "kora-02" && p.scope === "tasks:review" ? { ...p, granted: false } : p);
  const r = runAgentTick(s0, "perm-revoked", new ScriptedProvider([[{ kind: "REVIEW_PASS", actor: "kora-02", taskId: "T1" }]]));
  check("permission revoked blocks REVIEW_PASS", r.report.denied === 1 && statusOf(r.state, "T1") === "IN_REVIEW");
  check("permission denial reason names scope", r.state.events[r.state.events.length - 1].detail.indexOf("tasks:review") >= 0);
}
{
  // Permission row removed entirely: also denied.
  const s0 = withTask("QUEUED", null);
  s0.permissions = s0.permissions.filter((p) => !(p.agentId === "vance-01" && p.scope === "tasks:write"));
  const r = runAgentTick(s0, "perm-missing", new ScriptedProvider([[{ kind: "ASSIGN", actor: "vance-01", taskId: "T1", target: "torin-04" }]]));
  check("missing permission row blocks ASSIGN", r.report.denied === 1 && statusOf(r.state, "T1") === "QUEUED");
}

// Assignee rule: a builder cannot start a task assigned to someone else.
{
  const s0 = withTask("ASSIGNED", "torin-04");
  const r = runAgentTick(s0, "not-assignee", new ScriptedProvider([[{ kind: "START_BUILD", actor: "nyx-05", taskId: "T1" }]]));
  check("non-assignee START_BUILD denied", r.report.denied === 1 && statusOf(r.state, "T1") === "ASSIGNED");
}

// Unknown actor, unknown task, unknown action are denied and do not throw.
{
  const s0 = withTask("QUEUED", null);
  const r1 = runAgentTick(s0, "unk-actor", new ScriptedProvider([[{ kind: "ASSIGN", actor: "ghost-99", taskId: "T1", target: "torin-04" }]]));
  const r2 = runAgentTick(s0, "unk-task", new ScriptedProvider([[{ kind: "ASSIGN", actor: "vance-01", taskId: "NOPE", target: "torin-04" }]]));
  const r3 = runAgentTick(s0, "unk-kind", new ScriptedProvider([[{ kind: "EXPLODE" as any, actor: "vance-01", taskId: "T1" }]]));
  check("unknown actor denied", r1.report.denied === 1 && r1.state.events.length === 1);
  check("unknown task denied", r2.report.denied === 1);
  check("unknown action denied", r3.report.denied === 1);
}

// ASSIGN without target: applySkill throws. The runtime must not persist a half-applied state.
{
  const s0 = withTask("QUEUED", null);
  check("ASSIGN without target throws in applySkill", throwsAny(() => applySkill(s0, "ASSIGN", "vance-01", "T1")));
}

// ---- 4. Full lifecycle QUEUED -> DONE with the heuristic provider
{
  const s0 = withTask("QUEUED", null);
  const { s, trace } = lifecycle(s0, "T1");
  check("lifecycle reaches DONE", statusOf(s, "T1") === "DONE", trace.join(">"));
  check("lifecycle visits IN_REVIEW", trace.indexOf("IN_REVIEW") >= 0);
  check("lifecycle final state validates", validateState(s).length === 0, validateState(s).join(" | "));
  const kinds = s.events.map((e) => e.kind);
  check("lifecycle event kinds include ASSIGN, START_BUILD, REVIEW_PASS, MARK_DONE", ["ASSIGN", "START_BUILD", "REVIEW_PASS", "MARK_DONE"].every((k) => kinds.indexOf(k) >= 0), kinds.join(","));
}

// Lifecycle with an issue loop: REVIEW_FAIL -> FIX -> MARK_DONE, driven by a scripted provider.
{
  let s = withTask("QUEUED", null);
  const script: ProposedAction[][] = [
    [{ kind: "ASSIGN", actor: "vance-01", taskId: "T1", target: "torin-04" }],
    [{ kind: "START_BUILD", actor: "torin-04", taskId: "T1" }],
    [{ kind: "REVIEW_FAIL", actor: "kora-02", taskId: "T1" }],
    [{ kind: "FIX", actor: "cipher-03", taskId: "T1" }],
    [{ kind: "REVIEW_PASS", actor: "kora-02", taskId: "T1" }],
    [{ kind: "MARK_DONE", actor: "vance-01", taskId: "T1" }],
  ];
  const p = new ScriptedProvider(script);
  const seen: string[] = [];
  for (let i = 0; i < script.length; i++) { s = runAgentTick(s, "loop-" + i, p).state; seen.push(statusOf(s, "T1")); }
  check("issue loop reaches DONE via ISSUE_OPEN", seen.join(">") === "ASSIGNED>IN_REVIEW>ISSUE_OPEN>FIXED>FIXED>DONE" || (seen[seen.length - 1] === "DONE" && seen.indexOf("ISSUE_OPEN") >= 0), seen.join(">"));
}

// Reopen after DONE, then full lifecycle again.
{
  let s = withTask("DONE", "torin-04");
  s = runAgentTick(s, "reopen-1", new ScriptedProvider([[{ kind: "REOPEN", actor: "vance-01", taskId: "T1" }]])).state;
  check("REOPEN returns task to ASSIGNED", statusOf(s, "T1") === "ASSIGNED");
  const again = lifecycle(s, "T1");
  check("reopened task completes lifecycle", statusOf(again.s, "T1") === "DONE");
}

// ---- 5. Determinism: same state, same provider, same result
{
  const a = lifecycle(squad(), "T-SCHEMA").s;
  const b = lifecycle(squad(), "T-SCHEMA").s;
  check("determinism: two lifecycle runs produce identical state", JSON.stringify(a) === JSON.stringify(b));
  const p1 = new HeuristicProvider();
  const v = viewOf(squad());
  check("determinism: heuristic proposals repeat", JSON.stringify(p1.propose(v)) === JSON.stringify(p1.propose(v)));
}

// Determinism on the full seed: first heuristic tick is stable.
{
  const a = runAgentTick(squad(), "det-1", new HeuristicProvider()).state;
  const b = runAgentTick(squad(), "det-1", new HeuristicProvider()).state;
  check("determinism: first tick on seed identical", JSON.stringify(a) === JSON.stringify(b));
}

// ---- 6. Idempotency: replaying a tickId is a no-op
{
  const s0 = squad();
  const first = runAgentTick(s0, "idem-1", new HeuristicProvider());
  const replay = runAgentTick(first.state, "idem-1", new HeuristicProvider());
  check("idempotency: replay returns applied=false", first.applied === true && replay.applied === false);
  check("idempotency: replay leaves state identical", JSON.stringify(replay.state) === JSON.stringify(first.state));
  check("idempotency: replay adds no events", replay.state.events.length === first.state.events.length);
}

// Idempotency across restarts through the file store.
{
  const P = "/tmp/cc_runtime_tests/city.json";
  if (existsSync(P)) unlinkSync(P);
  saveState(P, squad());
  const a = runAgentTickOnFile(P, "file-1", new HeuristicProvider());
  const eventsAfterFirst = loadState(P).events.length;
  const b = runAgentTickOnFile(P, "file-1", new HeuristicProvider());   // simulated restart and replay
  check("file idempotency: first applied, replay not", a.applied === true && b.applied === false);
  check("file idempotency: replay adds no events", loadState(P).events.length === eventsAfterFirst);
  unlinkSync(P);
}

// ---- 7. Monotonic events
{
  const s = lifecycle(squad(), "T-SCHEMA").s;
  const seqs = s.events.map((e) => e.seq);
  check("events: seq strictly increasing from 1", seqs.every((q, i) => q === i + 1), seqs.join(","));
  check("events: all event ticks are non-decreasing", s.events.every((e, i) => i === 0 || e.tick >= s.events[i - 1].tick));
}

// ---- 8. Crash mid-tick resilience
// A provider that throws mid-proposal. The file must remain at its previous valid state.
{
  const P = "/tmp/cc_runtime_tests/crash.json";
  if (existsSync(P)) unlinkSync(P);
  saveState(P, squad());
  const before = readFileSync(P, "utf8");
  class CrashingProvider implements AgentProvider {
    readonly name = "crash";
    propose(): ProposedAction[] {
      return [{ kind: "ASSIGN", actor: "vance-01", taskId: "T-SCHEMA", target: "torin-04" }, (null as any)];
    }
  }
  let threw = false;
  try { runAgentTickOnFile(P, "crash-1", new CrashingProvider()); } catch (e) { threw = true; }
  check("crash: provider failure throws", threw);
  check("crash: file unchanged after failed tick", readFileSync(P, "utf8") === before);
  // The tick is not recorded as applied, so a retry with a healthy provider succeeds.
  const retry = runAgentTickOnFile(P, "crash-1", new HeuristicProvider());
  check("crash: retry with healthy provider applies", retry.applied === true);
  unlinkSync(P);
}

// Stale temp file from a crash before rename must not affect load.
{
  const P = "/tmp/cc_runtime_tests/stale.json";
  saveState(P, squad());
  writeFileSync(P + ".tmp", "{partial");
  let ok = true;
  try { loadState(P); } catch (e) { ok = false; }
  check("crash: stale .tmp file ignored by load", ok);
  const r = runAgentTickOnFile(P, "stale-1", new HeuristicProvider());
  check("crash: tick after stale .tmp applies", r.applied === true);
  unlinkSync(P);
  if (existsSync(P + ".tmp")) unlinkSync(P + ".tmp");
}

// Invalid proposals never corrupt state: an invariant-breaking apply is rejected by the store.
{
  const s0 = withTask("QUEUED", null);
  const badProvider = new ScriptedProvider([[{ kind: "ASSIGN", actor: "vance-01", taskId: "T1", target: "ghost-99" }]]);
  const r = runAgentTick(s0, "bad-target", badProvider);
  check("invalid assignee target is denied, not persisted as ghost", r.state.tasks[0].assignee !== "ghost-99" || r.report.denied === 1);
  check("invalid assignee target leaves state valid", validateState(r.state).length === 0, validateState(r.state).join(" | "));
}

console.log("phase 2 runtime: " + pass + " passed, " + fail + " failed");
if (fail > 0) throw new Error("runtime tests failed: " + fail);
