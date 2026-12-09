// Heartbeat ticker (every 15 minutes, Europe/Berlin): runs one tick of city/engine.ts and persists city state between runs, including the D9 workforce.
import { readState, writeState } from "/poke/automation-runtime.ts";
import { buildCitizenRoster, type Citizen } from "./supervisor.ts";
import { createCity, tick, type CityState } from "./city/engine.ts";
import type { Ledger } from "./city/economy.ts";
import type { Incident } from "./city/incidents.ts";
import { createWorkforce, type WorkforceState } from "./city/workforce.ts";

type HeartState = { [key: string]: unknown; tick: number; roster: Citizen[]; ledger: Ledger; incidents: Incident[]; workforce: WorkforceState };

function loadState(prev: unknown): CityState {
  if (prev && typeof prev === "object" && "tick" in prev && "roster" in prev && "ledger" in prev && "incidents" in prev) {
    const t = prev.tick;
    const r = prev.roster;
    const l = prev.ledger;
    const i = prev.incidents;
    const w = "workforce" in prev ? prev.workforce : undefined;
    if (typeof t === "number" && Array.isArray(r) && l && typeof l === "object" && Array.isArray(i)) {
      const wf = w && typeof w === "object" && "workers" in w && "board" in w ? (w as WorkforceState) : createWorkforce(r);
      return { tick: t, roster: r, ledger: { ...l } as Ledger, incidents: i, workforce: wf };
    }
  }
  return createCity(buildCitizenRoster(200));
}

export async function automation() {
  const state = loadState(readState());
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }));
  const report = tick(state, hour);
  if (!report.balanced) throw new Error("ledger imbalance at tick " + report.state.tick);
  const next: HeartState = {
    tick: report.state.tick,
    roster: report.state.roster,
    ledger: report.state.ledger,
    incidents: report.state.incidents,
    workforce: report.state.workforce ?? createWorkforce(report.state.roster),
  };
  writeState(next);
  return null;
}
