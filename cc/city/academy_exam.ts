// Nexus Academy qualification gate. Pure. A worker must hold a current certification for a squad task category before
// the assignment logic may route work to them. Uncertified workers go to an exam first. Certifications expire and
// need periodic re-examination to keep the working license.
export const CERT_VALID_TICKS = 96;     // a certification is valid for this many heartbeat ticks
export const EXAM_PASS_SCORE = 70;      // score out of 100 needed to pass
export const RECERT_WINDOW_TICKS = 8;   // an expiring license may be renewed this many ticks before it lapses

export interface Certification { citizenId: string; category: string; issuedTick: number; expiresTick: number; score: number; }
export interface AcademyState { version: number; certs: Record<string, Certification>; exams: ExamRecord[]; }
export interface ExamRecord { citizenId: string; category: string; tick: number; score: number; passed: boolean; }

export const ACADEMY_VERSION = 1;
export function emptyAcademy(): AcademyState { return { version: ACADEMY_VERSION, certs: {}, exams: [] }; }

function key(citizenId: string, category: string): string { return citizenId + "|" + category; }

// Deterministic score from a seed string, 0 to 100. The real exam hook can replace this; the default keeps runs reproducible.
export function examScore(citizenId: string, category: string, attempt: number): number {
  let h = 2166136261;
  const s = citizenId + "|" + category + "|" + attempt;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h % 101;
}

// True when the worker holds a certification for the category that has not expired at this tick.
export function isCertified(st: AcademyState, citizenId: string, category: string, tick: number): boolean {
  const c = st.certs[key(citizenId, category)];
  return !!c && tick < c.expiresTick;
}

// Records an exam attempt. A pass issues or renews the license. A fail changes nothing and is logged.
export function takeExam(st: AcademyState, citizenId: string, category: string, tick: number, score: number): AcademyState {
  const passed = score >= EXAM_PASS_SCORE;
  const exams = st.exams.concat([{ citizenId, category, tick, score, passed }]);
  if (!passed) return { ...st, exams };
  const certs = { ...st.certs, [key(citizenId, category)]: { citizenId, category, issuedTick: tick, expiresTick: tick + CERT_VALID_TICKS, score } };
  return { ...st, certs, exams };
}

// Certifications that are inside the renewal window and still valid. Used to schedule re-examinations.
export function dueForRecert(st: AcademyState, tick: number): Certification[] {
  return Object.values(st.certs).filter((c) => tick < c.expiresTick && c.expiresTick - tick <= RECERT_WINDOW_TICKS);
}

// Routes an assignment. A certified worker is assigned directly. An uncertified worker is sent to an exam first.
export function gateAssignment(st: AcademyState, citizenId: string, category: string, tick: number): { allowed: boolean; route: "ASSIGN" | "EXAM"; reason: string } {
  if (isCertified(st, citizenId, category, tick)) return { allowed: true, route: "ASSIGN", reason: "certified for " + category };
  return { allowed: false, route: "EXAM", reason: citizenId + " is not certified for " + category + "; routed to the Academy exam" };
}
