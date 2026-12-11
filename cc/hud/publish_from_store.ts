// Publishes the HUD snapshot from the platform heartbeat store. Store-only: no file imports, so it typechecks in the trigger runtime.
import { readState } from "/poke/automation-runtime.ts";
import { buildLiveHud } from "./export_live.ts";
import { createWorkforce } from "../city/workforce.ts";
import { createCity, type CityState } from "../city/engine.ts";
import { buildCitizenRoster } from "../supervisor.ts";

export function isCityState(v: unknown): v is CityState {
  if (!v || typeof v !== "object") return false;
  return "tick" in v && typeof v.tick === "number" && "roster" in v && Array.isArray(v.roster) && "ledger" in v && "incidents" in v && Array.isArray(v.incidents);
}

// Returns the HUD JSON built from the stored state. Writing to hud/live.json is done by the heartbeat's publish step.
export function buildHudJson(state: CityState, now: Date): { json: string; tick: number; workers: number } {
  const workforce = state.workforce ?? createWorkforce(state.roster);
  const json = JSON.stringify(buildLiveHud({ ...state, workforce }, now), null, 2);
  return { json, tick: state.tick, workers: Object.keys(workforce.workers).length };
}

export async function automation() {
  const stored = readState();
  const s = stored === null ? createCity(buildCitizenRoster(200)) : stored;
  if (!isCityState(s)) throw new Error("heartbeat state missing or invalid; HUD not built");
  const r = buildHudJson(s, new Date());
  return "HUD built. Tick " + r.tick + ", workers " + r.workers + ". Snapshot length " + r.json.length + ".";
}
