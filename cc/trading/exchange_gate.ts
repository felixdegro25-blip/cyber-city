// Real exchange gate for D10 (raw materials, stocks, crypto). Pure. Only units with a currently valid Mercator certificate may enter.
import { isCertified, type AcademyState } from "../city/academy_exam.ts";
import { TRADING_CATEGORY } from "./mercator_academy.ts";
export interface GateDecision { allowed: boolean; reason: string; }
export const EXCHANGE_INSTRUMENTS = ["RAW_MATERIAL", "STOCK", "CRYPTO"] as const;
export function enterExchange(st: AcademyState, unitId: string, tick: number): GateDecision {
  if (isCertified(st, unitId, TRADING_CATEGORY, tick)) return { allowed: true, reason: "valid Mercator certificate" };
  return { allowed: false, reason: unitId + " has no valid Mercator certificate; exchange access denied" };
}
