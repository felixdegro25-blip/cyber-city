// District chair hook (DECREE APEX00_002, permanent rule): every newly registered district receives one voting Vorstand seat in the Assembly.
// Pure functions, no I/O. Idempotent: registering an existing district never adds a second chair.
import type { ParlMember } from "../supervisor.ts";

export interface DistrictRecord { code: string; chairName: string; }

export interface RegistryState { districts: DistrictRecord[]; roster: ParlMember[]; }

export function chairIdFor(code: string): string {
  return "vs-" + code.replace(/^D/, "").padStart(2, "0").toLowerCase();
}

// Registers a district and provisions its Vorstand seat. Returns a new state; the input is not mutated.
export function registerDistrict(state: RegistryState, code: string, chairName: string): RegistryState {
  if (!/^D[0-9]{1,2}$/.test(code)) throw new Error("invalid district code " + code);
  if (!chairName.trim()) throw new Error("chair name required for " + code);
  if (state.districts.some((d) => d.code === code)) return state;  // already registered: no duplicate seat
  const id = chairIdFor(code);
  if (state.roster.some((m) => m.id === id)) throw new Error("seat id clash " + id);
  const seat: ParlMember = {
    id, name: chairName, kind: "LEADER", rank: "Vorstand", faction: null,
    district: code, jurisdiction: "district " + code + " affairs and seat in the Assembly",
  };
  return { districts: state.districts.concat([{ code, chairName }]), roster: state.roster.concat([seat]) };
}

// Lists registered districts that have no Vorstand seat. Used when loading a saved state.
export function missingChairs(state: RegistryState): string[] {
  return state.districts.filter((d) => !state.roster.some((m) => m.rank === "Vorstand" && m.district === d.code)).map((d) => d.code);
}

// Repairs a state where a registered district has lost its seat. Adds the missing seat only; never duplicates one.
export function repairChairs(state: RegistryState): RegistryState {
  let s: RegistryState = { districts: state.districts, roster: state.roster };
  for (const code of missingChairs(state)) {
    const d = state.districts.find((x) => x.code === code);
    if (!d) continue;
    const id = chairIdFor(code);
    if (s.roster.some((m) => m.id === id)) throw new Error("seat id clash " + id);
    s = { districts: s.districts, roster: s.roster.concat([{ id, name: d.chairName, kind: "LEADER", rank: "Vorstand", faction: null, district: code, jurisdiction: "district " + code + " affairs and seat in the Assembly" }]) };
  }
  return s;
}
