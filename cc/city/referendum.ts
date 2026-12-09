// Citizen referendum (Volksabstimmung). Every citizen votes on every motion from district interest, shift, company,
// burnout and a personal view. Pure and deterministic: the same roster and motion always give the same result.
import type { Citizen, CitizenCompany, District, Shift } from "../supervisor.ts";
import { clamp, unit } from "./common.ts";
import { CITY_DISTRICTS } from "./incidents.ts";

export type Vote = "YES" | "NO" | "ABSTAIN";
export type MotionTopic = "WORK_HOURS" | "SECURITY" | "HEALTH" | "CREDITS" | "CITY_GENERAL";
export interface Motion { id: string; title: string; topic: MotionTopic; }
export interface Opinion { citizenId: string; motionId: string; vote: Vote; support: number; reason: string; }
export interface Tally { yes: number; no: number; abstain: number; }
export interface ReferendumResult { motionId: string; title: string; total: number; totals: Tally; passed: boolean; byDistrict: Record<string, Tally>; opinions: Opinion[]; }

export const VOTE_BAND = 0.15;

export const DISTRICT_INTEREST: Record<District, Record<MotionTopic, number>> = {
  D1: { WORK_HOURS: 0, SECURITY: 0.2, HEALTH: 0, CREDITS: 0.2, CITY_GENERAL: 0.4 },
  D2: { WORK_HOURS: -0.2, SECURITY: 0, HEALTH: 0.8, CREDITS: 0, CITY_GENERAL: 0.1 },
  D3: { WORK_HOURS: -0.1, SECURITY: 0, HEALTH: 0.2, CREDITS: 0, CITY_GENERAL: 0.2 },
  D4: { WORK_HOURS: 0.3, SECURITY: 0, HEALTH: -0.1, CREDITS: 0.3, CITY_GENERAL: 0 },
  D5: { WORK_HOURS: -0.5, SECURITY: -0.1, HEALTH: 0.2, CREDITS: -0.1, CITY_GENERAL: 0.1 },
  D6: { WORK_HOURS: 0, SECURITY: 0.6, HEALTH: 0, CREDITS: 0, CITY_GENERAL: 0.1 },
  D7: { WORK_HOURS: 0, SECURITY: 0.8, HEALTH: -0.1, CREDITS: 0, CITY_GENERAL: -0.1 },
};

export const SHIFT_WORK_HOURS_BIAS: Record<Shift, number> = { "Shift A": 0.1, "Shift B": 0, "Shift C": -0.3 };

// Occupation (company) leanings per topic.
export const COMPANY_LEANING: Record<CitizenCompany, Partial<Record<MotionTopic, number>>> = {
  "Forge Dynamics": { WORK_HOURS: 0.2, CREDITS: 0.2 },
  "Aegis Border": { SECURITY: 0.3 },
  "Synapse Health": { HEALTH: 0.3 },
  "Vector Recon": { SECURITY: 0.2 },
  "Nexus Academy": { CITY_GENERAL: 0.1 },
  "Mint Dynamics": { CREDITS: 0.3 },
  "Parliamentary Staff": { CITY_GENERAL: 0.2 },
};

export const CITY_MOTIONS: Motion[] = [
  { id: "M-01", title: "Reduce standard shift length by one hour", topic: "WORK_HOURS" },
  { id: "M-02", title: "Expand D6 security patrols", topic: "SECURITY" },
  { id: "M-03", title: "Fund free burnout recovery leave in D2", topic: "HEALTH" },
];

export function opinionOf(c: Citizen, m: Motion): Opinion {
  const factors: [string, number][] = [];
  factors.push(["district interest", DISTRICT_INTEREST[c.district][m.topic]]);
  if (m.topic === "WORK_HOURS") {
    factors.push(["shift " + c.shift, SHIFT_WORK_HOURS_BIAS[c.shift]]);
    factors.push(["burnout", -0.8 * (c.burnout / 100)]);
  }
  if (m.topic === "HEALTH") factors.push(["burnout", 0.6 * (c.burnout / 100)]);
  factors.push(["occupation", COMPANY_LEANING[c.company][m.topic] ?? 0]);
  factors.push(["personal view", (unit(c.id + "|" + m.id) - 0.5) * 0.6]);
  const raw = factors.reduce((s, f) => s + f[1], 0);
  const support = clamp(raw, -1, 1);
  const vote: Vote = support > VOTE_BAND ? "YES" : support < -VOTE_BAND ? "NO" : "ABSTAIN";
  const top = factors.reduce((best, f) => (Math.abs(f[1]) > Math.abs(best[1]) ? f : best));
  return { citizenId: c.id, motionId: m.id, vote, support: Math.round(support * 1000) / 1000, reason: top[0] + " weighs " + (top[1] >= 0 ? "for" : "against") };
}

function emptyTally(): Tally { return { yes: 0, no: 0, abstain: 0 }; }

export function runReferendum(roster: Citizen[], m: Motion): ReferendumResult {
  const totals = emptyTally();
  const byDistrict: Record<string, Tally> = {};
  for (const d of CITY_DISTRICTS) byDistrict[d] = emptyTally();
  const opinions = roster.map((c) => {
    const op = opinionOf(c, m);
    const key = op.vote === "YES" ? "yes" : op.vote === "NO" ? "no" : "abstain";
    totals[key] += 1;
    byDistrict[c.district][key] += 1;
    return op;
  });
  return { motionId: m.id, title: m.title, total: roster.length, totals, passed: totals.yes > totals.no, byDistrict, opinions };
}
