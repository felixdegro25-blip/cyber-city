// Wiring: runs one productivity cycle, then records its CPI snapshot in the ledger and feeds idle work to the queue.
// Save order and idempotency match the integrated loop: a tickId gates the whole step.
import { loadState, saveState, applyTick, StoreError } from "../state/store.ts";
import { validateState } from "../state/schema.ts";
import * as Q from "../queue/queue.ts";
import { runCycle, type Report } from "./engine.ts";
import { record, emptyLedger, validateLedger, type CpiLedger } from "./cpi.ts";
import { loadLedger, saveLedger } from "./ledger_io.ts";

// Enqueue the new real work (generated tasks and idle work) so the integrated loop can lease it.
// Idle tasks start at ASSIGNED, so they are queued at ASSIGNED with the builder or agent as the required target.
export function queueNewWork(q: Q.QueueState, report: Report, stateTasks: { id: string; projectId: string; status: string; assignee: string | null }[], now: number): Q.QueueState {
  let out = q;
  for (const id of report.generated) {
    if (out.items.some((i) => i.id === id)) continue;
    out = Q.enqueue(out, { id, priority: "NORMAL", stepStatus: "QUEUED", requiredRole: "LEAD", requiredScope: "tasks:write" }, now);
  }
  return out;
}

// One file-backed productivity tick. Idempotent per tickId: a replay changes nothing on disk.
export function runProductivityTickOnFiles(cityPath: string, queuePath: string, ledgerPath: string, tickId: string, now: number, burnout: Record<string, number> = {}): { applied: boolean; cpi: number; generated: string[]; idleAssigned: number } {
  const city = loadState(cityPath);
  const queue = Q.loadQueue(queuePath);
  const ledger = loadLedger(ledgerPath);
  if (city.lastTickId === tickId) return { applied: false, cpi: NaN, generated: [], idleAssigned: 0 };
  const cycle = runCycle(city, burnout);
  const next = { ...cycle.state, lastTickId: tickId };
  const problems = validateState(next);
  if (problems.length) throw new StoreError("productivity cycle produced invalid state: " + problems.join("; "));
  const q2 = queueNewWork(queue, cycle.report, next.tasks, now);
  const l2 = record(ledger, cycle.report.cpi);
  // Save the city first, then the queue and ledger. A crash after the city save is caught by the tickId on the city.
  saveState(cityPath, next);
  Q.saveQueue(queuePath, q2);
  saveLedger(ledgerPath, l2);
  return { applied: true, cpi: cycle.report.cpi.cpi, generated: cycle.report.generated, idleAssigned: cycle.report.idleAssigned.length };
}
