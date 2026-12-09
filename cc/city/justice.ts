// Police and justice in D6: verbal warnings (Verwarnungen), probation, and log checks. Escalation is deterministic.
import type { Citizen } from "../supervisor.ts";
import { fine } from "./economy.ts";
import type { Ledger } from "./economy.ts";

export type Offence = "CURFEW" | "UNAUTHORIZED_ZONE" | "LOG_MISMATCH";
export type Sanction = "WARNING" | "PROBATION" | "FINE";
export interface CaseRecord { citizenId: string; offences: number; sanction: Sanction; probationUntilTick: number | null; }
export const POLICE_DISTRICT = "D6";
export const PROBATION_TICKS = 24;
export const FINE_AMOUNT = 50;

// Escalation: 1st offence warning, 2nd probation, 3rd and later a fine, plus probation.
export function sanctionFor(priorOffences: number): Sanction {
  if (priorOffences <= 0) return "WARNING";
  if (priorOffences === 1) return "PROBATION";
  return "FINE";
}

export function processOffence(records: Record<string, CaseRecord>, c: Citizen, tick: number): { records: Record<string, CaseRecord>; sanction: Sanction } {
  const prior = records[c.id]?.offences ?? 0;
  const sanction = sanctionFor(prior);
  const rec: CaseRecord = {
    citizenId: c.id,
    offences: prior + 1,
    sanction,
    probationUntilTick: sanction === "PROBATION" || sanction === "FINE" ? tick + PROBATION_TICKS : records[c.id]?.probationUntilTick ?? null,
  };
  return { records: { ...records, [c.id]: rec }, sanction };
}

export function applyFineIfDue(l: Ledger, rec: CaseRecord, tick: number): Ledger {
  if (rec.sanction !== "FINE") return l;
  return fine(l, rec.citizenId, FINE_AMOUNT, tick, "D6 fine, offence " + rec.offences);
}

export function onProbation(records: Record<string, CaseRecord>, citizenId: string, tick: number): boolean {
  const r = records[citizenId];
  return r !== undefined && r.probationUntilTick !== null && tick < r.probationUntilTick;
}

// Log check: compares a citizen's logged shift hours against the shift window. Returns a mismatch flag.
export function logCheck(loggedHours: number, shiftHours: number): { ok: boolean; delta: number } {
  const delta = Math.round((loggedHours - shiftHours) * 100) / 100;
  return { ok: Math.abs(delta) <= 0.5, delta };
}
