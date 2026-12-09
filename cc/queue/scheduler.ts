// Scheduler: matches ready queue items to agents by role, permission scope (from the Phase 1 city state), and per-agent concurrency limits.
// Pure: takes queue and city state, returns the leases to grant. Persistence and the lease call stay in queue.ts.
import type { CityState } from "../state/schema.ts";
import { type QueueState, isReady, compareItems, expireLeases } from "./queue.ts";

export interface SchedulerConfig {
  maxConcurrentPerAgent: number; // default cap of simultaneously leased items per agent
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

// Agents eligible for an item: matching role (or any), has the required scope, and below the concurrency cap.
export function eligibleAgents(s: CityState, q: QueueState, itemId: string, cfg: SchedulerConfig): string[] {
  const it = q.items.find((i) => i.id === itemId);
  if (!it) return [];
  const load = currentLoad(q);
  return s.agents
    .filter((a) => it.requiredRole === null || a.role === it.requiredRole)
    .filter((a) => hasScope(s, a.id, it.requiredScope))
    .filter((a) => (load[a.id] ?? 0) < cfg.maxConcurrentPerAgent)
    .map((a) => a.id)
    .sort();
}

// Plan one scheduling pass at time `now`. Expires stale leases first, then grants leases in priority order.
// Each grant goes to the first eligible agent (sorted by id, so the plan is deterministic).
// Returns the new queue state and the grants that were made.
export function schedule(s: CityState, q0: QueueState, now: number, cfg: SchedulerConfig = DEFAULT_CONFIG): { queue: QueueState; grants: Grant[] } {
  let q = expireLeases(q0, now);
  const grants: Grant[] = [];
  const ready = q.items.filter((it) => isReady(q, it, now)).sort(compareItems);
  for (const it of ready) {
    const candidates = eligibleAgents(s, q, it.id, cfg);
    if (candidates.length === 0) continue;
    const agent = candidates[0];
    // Lease the specific item for this agent. lease() chooses the highest-priority ready item that matches
    // the requirement filters, so pass the agent's role and scope to pick the right item.
    const agentRec = s.agents.find((a) => a.id === agent)!;
    const r = leaseSpecific(q, it.id, agent, now, agentRec.role);
    if (!r) continue;
    q = r;
    grants.push({ agentId: agent, itemId: it.id });
  }
  return { queue: q, grants };
}

// Lease a specific item (not the globally next one). Returns null if the item is no longer leasable.
function leaseSpecific(q: QueueState, itemId: string, owner: string, now: number, role: string): QueueState | null {
  const it = q.items.find((i) => i.id === itemId);
  if (!it || !isReady(q, it, now)) return null;
  if (it.requiredRole !== null && it.requiredRole !== role) return null;
  const leased = { ...it, status: "LEASED" as const, attempts: it.attempts + 1, leaseOwner: owner, leaseExpiresAt: now + it.ttlMs };
  return { ...q, items: q.items.map((i) => (i.id === itemId ? leased : i)) };
}

