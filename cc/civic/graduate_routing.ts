// Graduate routing: certified Nexus graduates with a code-capable tier are queued as DEV work.
// Pure: returns the new queue. Each graduate gets one task, and a graduate already queued is never queued twice.
import { enqueue, type QueueState, type EnqueueSpec } from "../queue/queue.ts";

export interface Graduate { citizenId: string; tier: string; certified: boolean; }
export const CODE_TIERS = ["Mid", "Specialist", "Lead"];   // tiers allowed to take system code work

export function eligible(g: Graduate): boolean {
  return g.certified === true && CODE_TIERS.indexOf(g.tier) !== -1;
}

// Builds one queue spec per eligible graduate that is not already queued. Idempotent by task id.
export function routeGraduates(q: QueueState, grads: Graduate[], now: number): QueueState {
  let next = q;
  for (const g of grads) {
    if (!eligible(g)) continue;
    const id = "GRAD-" + g.citizenId;
    if (next.items.some((i) => i.id === id)) continue;
    const spec: EnqueueSpec = { id, priority: "NORMAL", requiredRole: "DEV", requiredScope: "tasks:build", requiredAgent: null, stepStatus: null };
    next = enqueue(next, spec, now);
  }
  return next;
}
