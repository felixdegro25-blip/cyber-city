// Scheduler: matches ready queue items to agents by role, permission scope (from the Phase 1 city state), specific-agent targeting, and per-agent concurrency limits.
// Pure: takes queue and city state, returns the new queue and the grants that were made. Persistence stays in queue.ts and the integration layer.
import type { CityState } from "../state/schema.ts";
import { type QueueState, isReady, compareItems, expireLeases, leaseItem } from "./queue.ts";

export interface SchedulerConfig {
  maxConcurrentPerAgent: number; // cap of simultaneously leased items per agent
}

export const DEFAULT_CONFIG: SchedulerConfig = { maxConcurrentPerAgent: 1 };

export interface Grant { agentId: string; itemId: string; }

// Count the leases each agent currently holds.
export function currentLoad(q: QueueState): Record<string, number> {
  const load: Record<string, number> = {};
  for (const it of q.items) if (it.status === "LEASED" && it.leaseOwner) load[it.leaseOwner] = (load[it.leaseOwner] ?? 0) + 1;
  return load;
}

// Whether an agent holds the permission scope required by an item (null scope needs nothing).
function hasScope(s: CityState, agentId: string, scope: string | null): boolean {
  if (scope === null) return true;
  return s.permissions.some((p) => p.agentId === agentId && p.scope === scope && p.granted === true);
}

// Agents eligible for an item: matching role (or any), specific agent (if set), has the required scope, and below the concurrency cap.
export function eligibleAgents(s: CityState, q: QueueState, itemId: string, cfg: SchedulerConfig): string[] {
  const it = q.items.find((i) => i.id === itemId);
  if (!it) return [];
  const load = currentLoad(q);
  return s.agents
    .filter((a) => it.requiredRole === null || a.role === it.requiredRole)
    .filter((a) => it.requiredAgent === null || a.id === it.requiredAgent)
    .filter((a) => hasScope(s, a.id, it.requiredScope))
    .filter((a) => (load[a.id] ?? 0) < cfg.maxConcurrentPerAgent)
    .map((a) => a.id)
    .sort();
}

// Plan one scheduling pass at time `now`. Expires stale leases first, then grants leases in priority order.
// Each grant goes to the first eligible agent (sorted by id, so the plan is deterministic).
// A blocked item never stops lower-priority items for other agents (no head-of-line blocking).
export function schedule(s: CityState, q0: QueueState, now: number, cfg: SchedulerConfig = DEFAULT_CONFIG): { queue: QueueState; grants: Grant[] } {
  let q = expireLeases(q0, now);
  const grants: Grant[] = [];
  const ready = q.items.filter((it) => isReady(q, it, now)).sort(compareItems);
  for (const it of ready) {
    const cur = q.items.find((i) => i.id === it.id)!;
    if (!isReady(q, cur, now)) continue;
    const candidates = eligibleAgents(s, q, it.id, cfg);
    if (candidates.length === 0) continue;
    q = leaseItem(q, it.id, candidates[0], now);
    grants.push({ agentId: candidates[0], itemId: it.id });
  }
  return { queue: q, grants };
}
