// One-shot migration: add WRK-0001..WRK-0500 (M-022B, 125 per employer) to the city workforce state, then run one heartbeat tick.
import { readState, writeState } from "/poke/automation-runtime.ts";
import { tick, createCity, type CityState } from "./city/engine.ts";
import type { Citizen } from "./supervisor.ts";
import { createWorkforce, EMPLOYERS, type Worker, type WorkforceState } from "./city/workforce.ts";
import { serialiseLiveHud } from "./hud/live_writer.ts";
import { buildCitizenRoster } from "./supervisor.ts";

export async function automation() {
  const prev = readState() as Partial<CityState> & { tick?: number; roster?: Citizen[] } | null;
  const roster: Citizen[] = prev && Array.isArray(prev.roster) ? prev.roster : buildCitizenRoster(200);
  let state: CityState = prev && typeof prev.tick === "number" && prev.ledger && Array.isArray(prev.incidents)
    ? { tick: prev.tick as number, roster, ledger: { ...prev.ledger }, incidents: prev.incidents ?? [], workforce: prev.workforce ?? createWorkforce(roster) }
    : createCity(roster);

  // Add WRK units once (idempotent: skip if already present).
  const wf: WorkforceState = state.workforce ?? createWorkforce(roster);
  if (!wf.workers["WRK-0001"]) {
    for (let i = 1; i <= 500; i++) {
      const id = "WRK-" + String(i).padStart(4, "0");
      const employer = EMPLOYERS[Math.floor((i - 1) / 125)];
      const w: Worker = { citizenId: id, tier: "Junior", certs: ["Junior"], status: "FREE", employer: null, jobId: null, salary: 0, trainingTicksLeft: 0 };
      wf.workers[id] = w;
    }
  }
  state = { ...state, workforce: wf };

  const report = tick(state, Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false })));
  if (!report.balanced) throw new Error("ledger imbalance at tick " + report.state.tick);
  const next = {
    tick: report.state.tick,
    roster: report.state.roster,
    ledger: { ...report.state.ledger, txs: report.state.ledger.txs.slice(-256) },
    incidents: report.state.incidents,
    workforce: report.state.workforce,
  };
  writeState(next);
  let hud = "";
  try { hud = serialiseLiveHud(next, new Date()); } catch (e) { hud = ""; }
  const wfCount = Object.keys(report.state.workforce!.workers).length;
  return "WRK migration done. Tick " + report.state.tick + ". Workers in state: " + wfCount + ". HUD serialised: " + (hud ? "yes" : "no") + ". Ledger balanced.";
}
