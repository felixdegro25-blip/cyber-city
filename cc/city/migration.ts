// District migration: citizens move between home, work, campus, hospital and leisure based on status, burnout and hour.
import { moveCitizen } from "../supervisor.ts";
import type { Citizen, District } from "../supervisor.ts";
import { unit } from "./common.ts";

export type Activity = "HOME" | "WORK" | "CAMPUS" | "HOSPITAL" | "LEISURE";
export const KKH_DISTRICT: District = "D2";
export const CAMPUS_DISTRICT: District = "D3";
export const LEISURE_DISTRICT: District = "D5";
export const KKH_BURNOUT_THRESHOLD = 85;

export interface Target { activity: Activity; district: District; }
export interface Move { citizenId: string; from: District; to: District; activity: Activity; }

export function targetFor(c: Citizen, hour: number): Target {
  if (c.status === "IN_KKH" || c.burnout >= KKH_BURNOUT_THRESHOLD) return { activity: "HOSPITAL", district: KKH_DISTRICT };
  if (c.status === "ON_DUTY") return { activity: "WORK", district: c.home };
  if (c.status === "IN_TRAINING") return { activity: "CAMPUS", district: CAMPUS_DISTRICT };
  if (unit(c.id + "|" + hour) > 0.5) return { activity: "LEISURE", district: LEISURE_DISTRICT };
  return { activity: "HOME", district: c.home };
}

export function migrateRoster(roster: Citizen[], hour: number): { roster: Citizen[]; moves: Move[] } {
  const moves: Move[] = [];
  const next = roster.map((c) => {
    const t = targetFor(c, hour);
    if (t.district === c.district) return c;
    moves.push({ citizenId: c.id, from: c.district, to: t.district, activity: t.activity });
    return moveCitizen(c, t.district);
  });
  return { roster: next, moves };
}
