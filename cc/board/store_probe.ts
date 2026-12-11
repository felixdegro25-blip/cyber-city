// Read-only probe of the platform store: reports shape, tick, worker count, ledger and board presence. Writes nothing.
import { readState } from "/poke/automation-runtime.ts";

export async function automation() {
  const s = readState();
  if (s === null || typeof s !== "object") return "PROBE: store returned " + (s === null ? "null" : typeof s);
  const o: Record<string, unknown> = s as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(",");
  const roster = Array.isArray(o.roster) ? o.roster.length : "absent";
  const wf = o.workforce && typeof o.workforce === "object" ? o.workforce as Record<string, unknown> : null;
  const workers = wf && wf.workers && typeof wf.workers === "object" ? Object.keys(wf.workers as Record<string, unknown>).length : "absent";
  const b = o.board && typeof o.board === "object" ? o.board as Record<string, unknown> : null;
  const bTasks = b && Array.isArray(b.tasks) ? b.tasks as { category?: string }[] : null;
  const withCat = bTasks ? bTasks.filter((t) => t.category !== undefined).length : "absent";
  const ledger = o.ledger && typeof o.ledger === "object" ? "present" : "absent";
  return "PROBE tick=" + String(o.tick) + " roster=" + roster + " workers=" + workers + " ledger=" + ledger + " boardTasks=" + (bTasks ? bTasks.length : "absent") + " boardWithCategory=" + withCat + " keys=" + keys;
}
