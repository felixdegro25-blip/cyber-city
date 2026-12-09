// Live exporter: builds the HUD snapshot from the heartbeat city state (tick, roster, D4 ledger, D9 workforce). Called from the heartbeat after writeState.
import { type CityState } from "../city/engine.ts";
import { summarize } from "../city/workforce.ts";
import { balanceOf, verifyLedger, TREASURY } from "../city/economy.ts";
import { CITY_DISTRICTS } from "../city/incidents.ts";

export interface LiveHud {
  generatedAt: string;
  tick: number;
  districts: { district: string; citizens: number; burnoutAlerts: number }[];
  workforce: { board: { id: string; employer: string; title: string; requiredTier: string; salary: number; openings: number }[]; summary: { open: number; employed: number; training: number; free: number } };
  d4Ledger: { integrity: boolean; mintDynamicsBalance: number; mintDynamicsWorkers: number };
  kkh: { inHospital: number };
  citizens: { id: string; name: string; district: string; tier: string; status: string; burnout: number; company: string; zulassung: string; team: string | null }[];
}

// Builds the snapshot. Pure: no I/O. The caller writes it to hud/live.json.
export interface CohortLookup { [citizenId: string]: { zulassung: string; team: string | null } }

export function buildLiveHud(state: { tick: number; roster: { district?: string; burnout: number; status: string }[]; ledger: any; workforce: any }, now: Date, cohort: CohortLookup = {}): LiveHud {
  const roster = state.roster as any[];
  const districts = CITY_DISTRICTS.map((d) => {
    const inD = roster.filter((c) => c.district === d);
    return { district: d, citizens: inD.length, burnoutAlerts: inD.filter((c) => c.burnout >= 85).length };
  });
  const board = (state.workforce?.board ?? []).map((j: any) => ({ id: j.id, employer: j.employer, title: j.title, requiredTier: j.requiredTier, salary: j.salary, openings: j.openings }));
  const mint = roster.filter((c) => c.company === "Mint Dynamics");
  return {
    generatedAt: now.toISOString(),
    tick: state.tick,
    districts,
    workforce: { board, summary: summarize(state.workforce) },
    d4Ledger: { integrity: verifyLedger(state.ledger), mintDynamicsBalance: balanceOf(state.ledger, "Mint Dynamics"), mintDynamicsWorkers: mint.length },
    kkh: { inHospital: roster.filter((c) => c.status === "IN_KKH").length },
    citizens: roster.map((c: any) => {
      const k = cohort[c.id];
      return { id: c.id, name: c.name, district: c.district, tier: c.tier, status: c.status, burnout: c.burnout, company: c.company, zulassung: k ? k.zulassung : "KEINE", team: k ? k.team : null };
    }),
  };
}
