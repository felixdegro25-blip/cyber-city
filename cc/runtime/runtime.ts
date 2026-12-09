// Agent Runtime: one idempotent tick applies the provider's proposals through the Phase 1 store.
// Every proposal is checked (role, permission, transition, assignee) before it is applied. Denials and applied actions are both logged as events.
// There is exactly one tick boundary: the Phase 1 store (applyTick / runTickOnFile). This module never nests a second tick gate.
import { appendEvent, applyTick, runTickOnFile } from "../state/store.ts";
import type { CityState } from "../state/schema.ts";
import { viewOf, type AgentProvider, type ProposedAction } from "./provider.ts";
import { checkAction, applySkill } from "./skills.ts";

export interface TickReport { applied: number; denied: number; proposed: number; }

// Applies a provider's proposals to a state that is already inside a tick boundary. Pure with respect to its input.
// Throws on a malformed proposal so the enclosing tick is aborted and nothing is persisted.
export function applyProposals(st: CityState, provider: AgentProvider): { state: CityState; report: TickReport } {
  const proposals: ProposedAction[] = provider.propose(viewOf(st));
  let cur = st;
  let applied = 0; let denied = 0;
  for (const p of proposals) {
    if (!p || typeof p !== "object") throw new Error("provider returned a malformed proposal");
    const check = checkAction(cur, p.kind, p.actor, p.taskId, p.target);
    if (!check.ok) {
      denied++;
      cur = appendEvent(cur, "DENIED", p.actor, p.kind + " " + p.taskId + ": " + check.reason);
      continue;
    }
    cur = applySkill(cur, p.kind, p.actor, p.taskId, p.target);
    applied++;
    cur = appendEvent(cur, p.kind, p.actor, p.taskId + (p.target ? " -> " + p.target : ""));
  }
  return { state: cur, report: { applied, denied, proposed: proposals.length } };
}

// Runs one idempotent tick on an in-memory state. Returns the next state, whether it was applied, and a report.
export function runAgentTick(s: CityState, tickId: string, provider: AgentProvider): { state: CityState; applied: boolean; report: TickReport } {
  let report: TickReport = { applied: 0, denied: 0, proposed: 0 };
  const r = applyTick(s, tickId, (st) => {
    const out = applyProposals(st, provider);
    report = out.report;
    return out.state;
  });
  return { state: r.state, applied: r.applied, report: r.applied ? report : { applied: 0, denied: 0, proposed: 0 } };
}

// File-backed tick: the store loads, runs ONE tick boundary around applyProposals, validates, and saves atomically.
export function runAgentTickOnFile(path: string, tickId: string, provider: AgentProvider): { applied: boolean; tick: number } {
  return runTickOnFile(path, tickId, (st) => applyProposals(st, provider).state);
}
