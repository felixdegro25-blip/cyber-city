// D9 Specializing (Arbeits- & Qualifikationszentrum): labor market for Cyber-City. Job board, skill tiers, Nexus Academy upskilling in D3, and free-agent hiring.
// Pure state transitions. Salaries are paid through economy.ts so the ledger invariant still holds. No randomness: every posting is a function of tick and employer.
import type { Citizen, Tier } from "../supervisor.ts";
import { paySalary, type Ledger } from "./economy.ts";
import { unit } from "./common.ts";

export const LABOR_DISTRICT = "D9";
export const LABOR_OFFICE = "Nexus Work & Career AG";
export const ACADEMY_DISTRICT = "D3";
export const SKILL_TIERS = ["Junior", "Mid", "Specialist", "Lead"] as const;
export type SkillTier = (typeof SKILL_TIERS)[number];
export const EMPLOYERS = ["Mint Dynamics", "RailCore", "Parlamentarix", "Dr. Snail Holding"] as const;
export type Employer = (typeof EMPLOYERS)[number];
export const TRAINING_TICKS = 8;   // ticks at the Nexus Academy (D3) per tier graduation
export const PAY_INTERVAL = 4;     // salaries are paid every 4 ticks
export const POSTING_INTERVAL = 24; // companies post new listings every 24 ticks
export const SALARY: Record<SkillTier, number> = { Junior: 300, Mid: 450, Specialist: 650, Lead: 900 };

export interface Job { id: string; employer: Employer; title: string; requiredTier: SkillTier; salary: number; openings: number; postedTick: number; }
export type WorkerStatus = "FREE" | "TRAINING" | "EMPLOYED";
export interface Worker {
  citizenId: string; tier: SkillTier; certs: SkillTier[]; status: WorkerStatus;
  employer: Employer | null; jobId: string | null; salary: number; trainingTicksLeft: number;
}
export interface WorkforceState { tick: number; board: Job[]; workers: Record<string, Worker>; }
export interface LaborEvent { kind: "POSTED" | "HIRED" | "ENROLLED" | "GRADUATED" | "PAID"; citizenId?: string; text: string; }
export interface LaborResult { state: WorkforceState; ledger: Ledger; events: LaborEvent[]; }

export function tierIndex(t: SkillTier): number { return SKILL_TIERS.indexOf(t); }

// Maps the citizen's existing supervisor tier onto a starting skill tier.
export function startingTier(t: Tier): SkillTier {
  if (t === "Tier 0" || t === "Tier 1") return "Junior";
  if (t === "Tier 2") return "Mid";
  if (t === "Tier 3") return "Specialist";
  return "Lead";
}

export function qualifies(w: Worker, job: Job): boolean {
  return w.status === "FREE" && tierIndex(w.tier) >= tierIndex(job.requiredTier) && w.certs.includes(job.requiredTier);
}

export function createWorkforce(roster: Citizen[]): WorkforceState {
  const workers: Record<string, Worker> = {};
  for (const c of roster) {
    const tier = startingTier(c.tier);
    const certs = SKILL_TIERS.slice(0, tierIndex(tier) + 1) as SkillTier[];
    workers[c.id] = { citizenId: c.id, tier, certs, status: "FREE", employer: null, jobId: null, salary: 0, trainingTicksLeft: 0 };
  }
  return { tick: 0, board: [], workers };
}

// Companies post listings on a fixed cycle. Postings are deterministic in (tick, employer).
export function postJobs(board: Job[], tick: number): { board: Job[]; events: LaborEvent[] } {
  if (tick % POSTING_INTERVAL !== 0) return { board, events: [] };
  const added: Job[] = [];
  EMPLOYERS.forEach((employer, i) => {
    const u = unit("job|" + tick + "|" + employer);
    if (u < 0.5) return;
    const tier = SKILL_TIERS[Math.floor(unit("tier|" + tick + "|" + employer) * SKILL_TIERS.length)];
    added.push({
      id: "JOB-" + tick + "-" + i, employer, title: employer + " " + tier + " role", requiredTier: tier,
      salary: SALARY[tier], openings: 1 + Math.floor(unit("open|" + tick + "|" + employer) * 3), postedTick: tick,
    });
  });
  const events: LaborEvent[] = added.map((j) => ({ kind: "POSTED", text: j.employer + " posted " + j.title + " (" + j.openings + " opening(s), " + j.salary + " CCC)" }));
  return { board: [...board, ...added], events };
}

// Best qualifying job for a free worker: highest salary, then lowest id.
export function bestJob(w: Worker, board: Job[]): Job | null {
  let best: Job | null = null;
  for (const j of board) {
    if (j.openings <= 0 || !qualifies(w, j)) continue;
    if (!best || j.salary > best.salary || (j.salary === best.salary && j.id < best.id)) best = j;
  }
  return best;
}

// One labor step: post jobs, let free agents apply, enroll the unplaced at the Academy, graduate trainees, pay salaries.
export function laborTick(state: WorkforceState, ledger: Ledger, tick: number): LaborResult {
  const events: LaborEvent[] = [];
  const posted = postJobs(state.board, tick);
  events.push(...posted.events);
  let board = posted.board;
  const workers: Record<string, Worker> = { ...state.workers };
  const ids = Object.keys(workers).sort();

  // Trainees progress; a finished course graduates one tier with a new certificate.
  for (const id of ids) {
    const w = workers[id];
    if (w.status !== "TRAINING") continue;
    const left = w.trainingTicksLeft - 1;
    if (left > 0) { workers[id] = { ...w, trainingTicksLeft: left }; continue; }
    const next = SKILL_TIERS[tierIndex(w.tier) + 1];
    workers[id] = { ...w, tier: next, certs: [...w.certs, next], status: "FREE", trainingTicksLeft: 0 };
    events.push({ kind: "GRADUATED", citizenId: id, text: id + " graduated from the Nexus Academy with " + next + " tier" });
  }

  // Free agents apply in id order. Hiring fills the best qualifying opening.
  for (const id of ids) {
    const w = workers[id];
    if (w.status !== "FREE") continue;
    const job = bestJob(w, board);
    if (!job) continue;
    workers[id] = { ...w, status: "EMPLOYED", employer: job.employer, jobId: job.id, salary: job.salary };
    board = board
      .map((j) => (j.id === job.id ? { ...j, openings: j.openings - 1 } : j))
      .filter((j) => j.openings > 0);
    events.push({ kind: "HIRED", citizenId: id, text: id + " hired by " + job.employer + " as " + job.title });
  }

  // Unplaced free agents stay in D3 to upskill.
  for (const id of ids) {
    const w = workers[id];
    if (w.status !== "FREE" || tierIndex(w.tier) >= SKILL_TIERS.length - 1) continue;
    workers[id] = { ...w, status: "TRAINING", trainingTicksLeft: TRAINING_TICKS };
    events.push({ kind: "ENROLLED", citizenId: id, text: id + " enrolled at the Nexus Academy in " + ACADEMY_DISTRICT + " for " + SKILL_TIERS[tierIndex(w.tier) + 1] + " tier" });
  }

  // Salaries: every PAY_INTERVAL ticks, employed workers are paid through the ledger.
  let next = ledger;
  if (tick % PAY_INTERVAL === 0) {
    for (const id of ids) {
      const w = workers[id];
      if (w.status !== "EMPLOYED") continue;
      next = paySalary(next, id, w.salary, tick, "salary " + w.employer);
      events.push({ kind: "PAID", citizenId: id, text: id + " paid " + w.salary + " CCC by " + w.employer });
    }
  }

  return { state: { tick: state.tick + 1, board, workers }, ledger: next, events };
}

export function summarize(state: WorkforceState): { open: number; employed: number; training: number; free: number } {
  const ws = Object.values(state.workers);
  return {
    open: state.board.reduce((s, j) => s + j.openings, 0),
    employed: ws.filter((w) => w.status === "EMPLOYED").length,
    training: ws.filter((w) => w.status === "TRAINING").length,
    free: ws.filter((w) => w.status === "FREE").length,
  };
}
