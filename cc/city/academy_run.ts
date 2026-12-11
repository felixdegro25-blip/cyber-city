// Academy exam run for all citizens across the routine categories the design squads need. Pure: returns new state.
// Score source is the deterministic examScore() default; the attempt loop retries up to 3 times per citizen and category.
import { takeExam, isCertified, examScore, type AcademyState } from "./academy_exam.ts";
export const RUN_CATEGORIES = ["ROUTINE_DEV", "HEARTBEAT", "CYBER_DEFENSE", "RECYCLING_WASTE", "DISTRICT", "AUDIT", "ENERGY_FUSION", "ORBITAL_LOGISTICS", "ARCHITECTURE_CIVIC", "ENTERTAINMENT_HOLODECK", "FRONTEND_UI", "ASMC_MORALE", "BUDGET"];
export const MAX_ATTEMPTS = 3;
export function runExams(st: AcademyState, citizenIds: string[], tick: number): AcademyState {
  let s = st;
  for (const cat of RUN_CATEGORIES) {
    for (const id of citizenIds) {
      if (isCertified(s, id, cat, tick)) continue;
      for (let a = 1; a <= MAX_ATTEMPTS; a++) {
        const score = examScore(id, cat, a);
        s = takeExam(s, id, cat, tick, score);
        if (score >= 70) break;
      }
    }
  }
  return s;
}
