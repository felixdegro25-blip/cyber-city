// City Living Engine: wires economy, migration, incidents, justice, petitions, news and the D9 labor market into one tick.
import type { Citizen } from "../supervisor.ts";
import { createLedger, payShift, verifyLedger, type Ledger } from "./economy.ts";
import { migrateRoster, type Move } from "./migration.ts";
import { dispatch, generateIncidents, type Incident } from "./incidents.ts";
import { compileNewsletter, type DayLog } from "./news.ts";
import { runReferendum, CITY_MOTIONS, type ReferendumResult } from "./referendum.ts";
import type { Tx } from "./economy.ts";
import { createWorkforce, laborTick, type LaborEvent, type WorkforceState } from "./workforce.ts";

export interface CityState { tick: number; roster: Citizen[]; ledger: Ledger; incidents: Incident[]; workforce?: WorkforceState; }

export function createCity(roster: Citizen[]): CityState {
  return { tick: 0, roster, ledger: createLedger(), incidents: [], workforce: createWorkforce(roster) };
}

export interface TickReport { state: CityState; moves: Move[]; newIncidents: Incident[]; txs: Tx[]; referenda: ReferendumResult[]; balanced: boolean; labor: LaborEvent[]; }

// One tick: migrate, pay onshift citizens, run the D9 labor market, generate and dispatch incidents, and hold a referendum on the day's motions.
export function tick(state: CityState, hour: number): TickReport {
  const before = state.ledger.txs.length;
  const mig = migrateRoster(state.roster, hour);
  let ledger = state.ledger;
  for (const c of mig.roster) if (c.status === "ON_DUTY") ledger = payShift(ledger, c, state.tick);
  let workforce = state.workforce ?? createWorkforce(mig.roster);
  const labor = laborTick(workforce, ledger, state.tick);
  workforce = labor.state;
  ledger = labor.ledger;
  const fresh = generateIncidents(state.tick);
  const incidents = dispatch([...state.incidents, ...fresh]);
  const referenda = state.tick % 7 === 0 ? CITY_MOTIONS.map((m) => runReferendum(mig.roster, m)) : [];
  const next: CityState = { tick: state.tick + 1, roster: mig.roster, ledger, incidents, workforce };
  return { state: next, moves: mig.moves, newIncidents: fresh, txs: ledger.txs.slice(before), referenda, balanced: verifyLedger(ledger), labor: labor.events };
}

export function dailyNewsletter(day: string, reports: TickReport[], petitionsFiled: number, justiceActions: number): string {
  const log: DayLog = {
    day,
    incidents: reports.flatMap((r) => r.newIncidents),
    moves: reports.flatMap((r) => r.moves),
    txs: reports.flatMap((r) => r.txs),
    referenda: reports.flatMap((r) => r.referenda),
    petitionsFiled,
    justiceActions,
  };
  return compileNewsletter(log);
}
