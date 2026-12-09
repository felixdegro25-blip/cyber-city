// Fast-track cohort: 30 candidates, chosen by ascending id (no performance data exists to rank them).
// Test outcome decides who is released. Pure: builds the cohort record; the caller saves it.
import { runQualification, QUAL_PASS, type QualResult } from "./qualification.ts";

export const COHORT_SIZE = 30;
export const TEAMS = ["Map/3D Engine", "HUD & UI Frontend", "State & Heartbeat", "QA & Gatekeeper"] as const;
export type Team = typeof TEAMS[number];

export interface CohortMember { citizenId: string; result: QualResult; status: "RELEASED" | "RETURNED_TO_SCHOOL"; team: Team | null; permit: "INTERIM_WORK_PERMIT" | null; }
export interface CohortRecord { size: number; passThreshold: number; mode: "SIMULATED"; members: CohortMember[]; passed: number; failed: number; teams: Record<Team, string[]>; }

export function candidates(n = COHORT_SIZE): string[] {
  const out: string[] = [];
  for (let i = 1; i <= n; i++) out.push("CIT-" + String(i).padStart(3, "0"));
  return out;
}

// Assigns passed candidates round-robin to the four teams, so sizes differ by at most one.
export function buildCohort(ids: string[] = candidates()): CohortRecord {
  const results = ids.map((id) => runQualification(id));
  const passedIds = results.filter((r) => r.passed).map((r) => r.citizenId);
  const teams = {} as Record<Team, string[]>;
  TEAMS.forEach((t) => { teams[t] = []; });
  passedIds.forEach((id, i) => { teams[TEAMS[i % TEAMS.length]].push(id); });
  const members: CohortMember[] = results.map((r) => {
    const team = r.passed ? TEAMS[passedIds.indexOf(r.citizenId) % TEAMS.length] : null;
    return { citizenId: r.citizenId, result: r, status: r.passed ? "RELEASED" : "RETURNED_TO_SCHOOL", team, permit: r.passed ? "INTERIM_WORK_PERMIT" : null };
  });
  return { size: ids.length, passThreshold: QUAL_PASS, mode: "SIMULATED", members, passed: passedIds.length, failed: ids.length - passedIds.length, teams };
}

// Validates the record: every candidate once, released exactly when passed, one team each, permits only for released members.
export function validateCohort(c: CohortRecord): string[] {
  const errs: string[] = [];
  const seen = new Set<string>();
  for (const m of c.members) {
    if (seen.has(m.citizenId)) errs.push("duplicate " + m.citizenId);
    seen.add(m.citizenId);
    if (m.result.passed !== (m.status === "RELEASED")) errs.push(m.citizenId + " status does not match test result");
    if (m.result.passed && !m.team) errs.push(m.citizenId + " released without a team");
    if (!m.result.passed && (m.team || m.permit)) errs.push(m.citizenId + " not passed but has team or permit");
  }
  if (seen.size !== c.size) errs.push("cohort covers " + seen.size + " of " + c.size);
  const inTeams = TEAMS.reduce((n, t) => n + c.teams[t].length, 0);
  if (inTeams !== c.passed) errs.push("team roster " + inTeams + " does not equal passed " + c.passed);
  return errs;
}
