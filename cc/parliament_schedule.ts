// Daily parliament timetable (Europe/Berlin) and auto-commit of ratified statutes to the ledger. Pure functions, no I/O.
import type { ParliamentSession, Statute } from "./supervisor.ts";
import { parlCreateSession, parlSeed, parlStep, PARL_DEMO_MOTIONS } from "./supervisor.ts";

export interface SchedulePhase { start: string; end: string; label: string; }

// Felix's approved timetable. Times are local wall-clock Europe/Berlin.
export const DAILY_SCHEDULE: SchedulePhase[] = [
  { start: "04:30", end: "04:30", label: "Citizen proposal deadline: citizens submit proposals to sector delegates" },
  { start: "04:30", end: "05:00", label: "Session planning and agenda consolidation by presidium and scribes" },
  { start: "05:00", end: "06:20", label: "Daily Bundestag plenary session" },
  { start: "06:20", end: "06:20", label: "Executive summary generated and delivered to Felix Degro by text message" },
];

export const SUMMARY_TIME = "06:20";
export const SUMMARY_TIMEZONE = "Europe/Berlin";

// Ledger: every ratified statute, appended once. Statutes are keyed by motion and session so re-runs never double-commit.
export interface LedgerEntry { commit: string; statute: Statute; }

export function commitStatutes(ledger: LedgerEntry[], statutes: Statute[]): LedgerEntry[] {
  const seen = new Set(ledger.map((e) => e.statute.sessionId + "/" + e.statute.motionId));
  const added: LedgerEntry[] = [];
  for (const s of statutes) {
    const key = s.sessionId + "/" + s.motionId;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push({ commit: "statute " + s.no + " " + s.motionId + " ratified " + s.ratifiedAt, statute: s });
  }
  return ledger.concat(added);
}

// Runs one full plenary (INTRODUCTIONS -> RATIFIED) with the deterministic demo driver.
export function runPlenary(sessionNumber: number, ts: string, priorStatutes: Statute[]): ParliamentSession {
  let s = parlCreateSession(sessionNumber, "Tagesplenum " + sessionNumber, priorStatutes);
  s = parlStep(s, ts); // INTRODUCTIONS -> PROPOSAL
  s = parlStep(s, ts); // table motion -> DEBATE
  let guard = 0;
  while (s.state !== "RATIFIED" && guard < 50) { s = parlStep(s, ts); guard++; }
  return s;
}

// Executive summary text for the 06:20 text message.
export function buildExecutiveSummary(s: ParliamentSession, dateLabel: string, committed: number): string {
  const lines: string[] = [];
  lines.push("Cyber-City executive summary, " + dateLabel + ".");
  lines.push("Session " + s.id + ": " + s.title + ".");
  if (s.motion) lines.push("Motion " + s.motion.id + ": " + s.motion.title + ". Outcome: " + (s.outcome ?? "none") + ".");
  const last = s.statutes[s.statutes.length - 1];
  const newStatute = s.outcome === "PASSED" && last && last.sessionId === s.id ? last : null;
  if (newStatute) lines.push("Ratified " + newStatute.no + ": YES " + newStatute.yes + ", NO " + newStatute.no_ + ", ABSTAIN " + newStatute.abstain + ".");
  lines.push("Statutes committed to ledger this run: " + committed + ". Total statutes: " + s.statutes.length + ".");
  return lines.join(" ");
}

export function nextMotion(sessionNumber: number) {
  return PARL_DEMO_MOTIONS[sessionNumber % PARL_DEMO_MOTIONS.length];
}

export { parlSeed };
