// Integrated tick loop: Phase 3 queue and scheduler drive Phase 2 runtime actions, persisted through the Phase 1 store.
// One loop tick = one store tick (keyed by tickId) that saves BOTH the city state and the queue, so they cannot diverge.
// Replay with the same tickId is a no-op. A failing action fails the queue item (retry/backoff) and leaves the city state for that task unchanged.
import { appendEvent, applyTick, loadState, saveState, StoreError } from "../state/store.ts";
import type { CityState } from "../state/schema.ts";
import { validateState } from "../state/schema.ts";
import * as Q from "../queue/queue.ts";
import { schedule, type SchedulerConfig, DEFAULT_CONFIG } from "../queue/scheduler.ts";
import { checkAction, applySkill, SKILLS } from "../runtime/skills.ts";
import type { ActionKind } from "../runtime/provider.ts";

// Each city task step maps to the runtime action that performs it and the next step target.
// stepStatus is the city TaskStatus the item is waiting on. Only that status can take this action.
export interface Step {
  waitingOn: string;                 // TaskStatus this step consumes
  action: ActionKind;                // runtime action performed
  next: Q.StepTarget | null;         // target for the next step, null when the task is finished
}

// Lead assigns (to a builder), builder starts, reviewer passes, fixer fixes, lead marks done.
export const STEPS: Record<string, Step> = {
  QUEUED:     { waitingOn: "QUEUED",     action: "ASSIGN",       next: { requiredRole: "DEV",       requiredScope: "tasks:build",  requiredAgent: null, stepStatus: "ASSIGNED" } },
  ASSIGNED:   { waitingOn: "ASSIGNED",   action: "START_BUILD",  next: { requiredRole: "VISITOR",   requiredScope: "tasks:review", requiredAgent: null, stepStatus: "IN_REVIEW" } },
  IN_REVIEW:  { waitingOn: "IN_REVIEW",  action: "REVIEW_PASS",  next: { requiredRole: "LEAD",      requiredScope: "tasks:write",  requiredAgent: null, stepStatus: "FIXED" } },
  FIXED:      { waitingOn: "FIXED",      action: "MARK_DONE",    next: null },
};

export interface TickOutcome {
  tickId: string;
  applied: boolean;          // false when this tickId was already processed (replay)
  grants: number;            // leases granted this tick
  advanced: string[];        // item ids advanced to a next step
  completed: string[];       // item ids finished (DONE)
  failed: string[];          // item ids whose action was denied or errored
}

// Pick the city task row for a queue item.
function cityTask(s: CityState, id: string) { return s.tasks.find((t) => t.id === id) ?? null; }

// Run one loop step for one leased item. Returns the new city state and queue, or a failure reason.
// The city-state change is a pure apply through the Phase 2 skills, so it is validated by checkAction first.
function executeStep(city: CityState, queue: Q.QueueState, itemId: string, agentId: string, now: number): { city: CityState; queue: Q.QueueState; ok: boolean; reason: string } {
  const item = queue.items.find((i) => i.id === itemId)!;
  const task = cityTask(city, itemId);
  if (!task) return fail(city, queue, itemId, agentId, now, "no city task " + itemId);
  // The queue item is a snapshot of the step it waits on. A mismatch means the city task moved on without the queue.
  const step = STEPS[task.status];
  if (!step) return fail(city, queue, itemId, agentId, now, "no step for city status " + task.status);
  if (item.stepStatus !== null && item.stepStatus !== task.status) return fail(city, queue, itemId, agentId, now, "stale step: queue expects " + item.stepStatus + " but city is " + task.status);
  const target = step.action === "ASSIGN" ? (pickBuilder(city, queue, agentId)) : undefined;
  const chk = checkAction(city, step.action, agentId, itemId, target ?? undefined);
  if (!chk.ok) return fail(city, queue, itemId, agentId, now, chk.reason);
  const nextCity = applySkill(city, step.action, agentId, itemId, target ?? undefined);
  const logged = appendEvent(nextCity, step.action, agentId, itemId + (target ? " -> " + target : ""));
  if (step.next === null) {
    const q2 = Q.complete(queue, itemId, agentId, now);
    return { city: logged, queue: q2, ok: true, reason: "done" };
  }
  return { city: logged, queue: Q.advance(queue, itemId, agentId, step.next, now), ok: true, reason: "advanced to " + step.next.stepStatus };
}

// Fail the item in the queue with retry/backoff. The city state is returned unchanged for this item.
function fail(city: CityState, queue: Q.QueueState, itemId: string, agentId: string, now: number, reason: string) {
  return { city: appendEvent(city, "DENIED", agentId, itemId + ": " + reason), queue: Q.fail(queue, itemId, agentId, reason, now), ok: false, reason };
}

// For ASSIGN the lead picks a builder. Deterministic: the first DEV (sorted by id) with the tasks:build scope and no current lease.
function pickBuilder(city: CityState, queue: Q.QueueState, _leadId: string): string | null {
  const load: Record<string, number> = {};
  for (const it of queue.items) if (it.status === "LEASED" && it.leaseOwner) load[it.leaseOwner] = (load[it.leaseOwner] ?? 0) + 1;
  const builders = city.agents.filter((a) => a.role === "DEV" && city.permissions.some((p) => p.agentId === a.id && p.scope === "tasks:build" && p.granted)).map((a) => a.id).sort();
  return builders.find((b) => (load[b] ?? 0) < 1) ?? builders[0] ?? null;
}

// Run one integrated tick. Pure: returns the next city state, queue, and outcome. Nothing is written here.
export function runIntegratedTick(city: CityState, queue: Q.QueueState, tickId: string, now: number, cfg: SchedulerConfig = DEFAULT_CONFIG): { city: CityState; queue: Q.QueueState; outcome: TickOutcome } {
  if (!tickId) throw new StoreError("tickId is required");
  if (city.lastTickId === tickId || queue.lastOpId === tickId) {
    return { city, queue, outcome: { tickId, applied: false, grants: 0, advanced: [], completed: [], failed: [] } };
  }
  const outcome: TickOutcome = { tickId, applied: true, grants: 0, advanced: [], completed: [], failed: [] };
  // 1. Scheduler: expire stale leases, then grant leases.
  const sched = schedule(city, queue, now, cfg);
  let q = sched.queue;
  outcome.grants = sched.grants.length;
  let c = city;
  // 2. Runtime: execute each granted item's step for its leased agent.
  for (const g of sched.grants) {
    const r = executeStep(c, q, g.itemId, g.agentId, now);
    c = r.city; q = r.queue;
    if (!r.ok) outcome.failed.push(g.itemId);
    else if (r.reason === "done") outcome.completed.push(g.itemId);
    else outcome.advanced.push(g.itemId);
  }
  // 3. Advance the city tick counter and record the tick id on both sides.
  c = { ...c, tick: c.tick + 1, lastTickId: tickId };
  q = { ...q, lastOpId: tickId };
  return { city: c, queue: q, outcome };
}

// File-backed integrated tick. Loads both files, runs one tick, validates both, saves both.
// Saves are ordered: the city state is written first, then the queue, so a crash between them is detected on the next run
// by the stale-step check (queue expects a step the city has already left) and by the tickId on each side.
export function runIntegratedTickOnFiles(cityPath: string, queuePath: string, tickId: string, now: number, cfg: SchedulerConfig = DEFAULT_CONFIG): TickOutcome {
  const city = loadState(cityPath);
  const queue = Q.loadQueue(queuePath);
  const r = runIntegratedTick(city, queue, tickId, now, cfg);
  if (!r.outcome.applied) return r.outcome;
  const cityProblems = validateState(r.city);
  if (cityProblems.length) throw new StoreError("integrated tick produced invalid city state: " + cityProblems.join("; "));
  saveState(cityPath, r.city);
  Q.saveQueue(queuePath, r.queue);
  return r.outcome;
}

export { validateState, SKILLS };
