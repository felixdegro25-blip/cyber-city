// Crisis and incident engine: traffic spikes and power anomalies per district, dispatched to squads.
import type { District } from "../supervisor.ts";
import { unit } from "./common.ts";

export type IncidentKind = "SPIKE" | "POWER_ANOMALY";
export type IncidentStatus = "OPEN" | "ASSIGNED" | "RESOLVED";
export interface Incident { id: string; kind: IncidentKind; district: District; severity: number; tick: number; status: IncidentStatus; squad: string | null; }

export const CITY_DISTRICTS: District[] = ["D1", "D2", "D3", "D4", "D5", "D6", "D7"];
export const SQUADS: string[] = ["Squad 01 (Team Alpha)", "Squad 02"];
export const SPIKE_THRESHOLD = 0.9;
export const POWER_THRESHOLD = 0.08;

export function generateIncidents(tick: number): Incident[] {
  const out: Incident[] = [];
  for (const d of CITY_DISTRICTS) {
    const u = unit("inc|" + tick + "|" + d);
    let kind: IncidentKind | null = null;
    if (u > SPIKE_THRESHOLD) kind = "SPIKE";
    else if (u < POWER_THRESHOLD) kind = "POWER_ANOMALY";
    if (kind === null) continue;
    const severity = 1 + Math.floor(unit("sev|" + tick + "|" + d) * 3);
    out.push({ id: "INC-" + tick + "-" + d, kind, district: d, severity, tick, status: "OPEN", squad: null });
  }
  return out;
}

// Highest severity first, round-robin across squads. Only OPEN incidents are dispatched.
export function dispatch(incidents: Incident[], squads: string[] = SQUADS): Incident[] {
  const order = incidents.filter((i) => i.status === "OPEN")
    .sort((a, b) => (b.severity - a.severity) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const squadOf = new Map<string, string>();
  order.forEach((inc, i) => squadOf.set(inc.id, squads[i % squads.length]));
  return incidents.map((inc) => {
    const sq = squadOf.get(inc.id);
    return sq === undefined ? inc : { ...inc, status: "ASSIGNED" as IncidentStatus, squad: sq };
  });
}

export function resolve(incidents: Incident[], id: string, squad: string): Incident[] {
  const inc = incidents.find((i) => i.id === id);
  if (!inc) throw new Error("unknown incident " + id);
  if (inc.status !== "ASSIGNED") throw new Error("incident " + id + " is not assigned");
  if (inc.squad !== squad) throw new Error("incident " + id + " belongs to " + inc.squad);
  return incidents.map((i) => (i.id === id ? { ...i, status: "RESOLVED" as IncidentStatus } : i));
}
