// Strictly read-only probe. Mirrors heartbeat.ts loadState and boardFrom (not exported there). Calls readState only. Never calls writeState.
import { readState } from "/poke/automation-runtime.ts";

function isObj(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object"; }

export async function automation() {
  const prev = readState();
  if (prev === null || prev === undefined) return "PROBE: readState returned null. No heartbeat state visible to this trigger.";
  const tickOk = "tick" in prev && typeof prev.tick === "number";
  const tick = tickOk ? String(prev.tick) : "invalid";
  const roster = Array.isArray(prev.roster) ? String(prev.roster.length) : "invalid";
  const ledgerOk = isObj(prev.ledger);
  const incidentsOk = Array.isArray(prev.incidents);
  const wf = isObj(prev.workforce) ? prev.workforce : null;
  const wfWorkers = wf && isObj(wf.workers) ? wf.workers : null;
  const workers = wfWorkers ? String(Object.keys(wfWorkers).length) : "absent";
  const b = isObj(prev.board) ? prev.board : null;
  const boardValid = !!b && "tasks" in b && "log" in b && "tick" in b && "version" in b && Array.isArray(b.tasks) && Array.isArray(b.log) && typeof b.tick === "number" && typeof b.version === "number";
  const boardTasks = b && Array.isArray(b.tasks) ? b.tasks.length : 0;
  const boardCategorised = b && Array.isArray(b.tasks) ? b.tasks.filter((t) => isObj(t) && t.category !== undefined).length : 0;
  return "PROBE tick=" + tick + " roster=" + roster + " workers=" + workers + " ledgerOk=" + ledgerOk + " incidentsOk=" + incidentsOk + " boardExists=" + boardValid + " boardTasks=" + boardTasks + " boardWithCategory=" + boardCategorised + " topKeys=" + Object.keys(prev).sort().join(",");
}
