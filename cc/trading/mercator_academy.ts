// Mercator Academy: trading specialisation for the Trade Hub (D10). Pure.
// Trading certificates expire after TRADE_CERT_TICKS (48), half the routine 96-tick interval, so traders are re-examined twice as often.
// Pass marks rise with every prior attempt: base 75, plus 2 per earlier exam, capped at 90 (progressive difficulty).
import { isCertified, examScore, type AcademyState, type Certification, type ExamRecord } from "../city/academy_exam.ts";
export const TRADING_CATEGORY = "TRADING_MARKET";
export const TRADE_CERT_TICKS = 48;
export const MERCATOR_BASE_PASS = 75;
export const MERCATOR_PASS_CAP = 90;
export const MERCATOR_PASS_STEP = 2;
export const MERCATOR_TRACKS = ["Aktien-Strategie", "Krypto-Strategie", "Rohstoff-Strategie", "Risikomanagement"] as const;

function key(citizenId: string): string { return citizenId + "|" + TRADING_CATEGORY; }

// Pass mark for the next exam: rises with the number of earlier Mercator exams for this citizen.
export function passMarkFor(st: AcademyState, citizenId: string): number {
  const prior = st.exams.filter((e: ExamRecord) => e.citizenId === citizenId && e.category === TRADING_CATEGORY).length;
  return Math.min(MERCATOR_PASS_CAP, MERCATOR_BASE_PASS + MERCATOR_PASS_STEP * prior);
}

// Records one Mercator attempt. A pass issues a 48-tick certificate. A fail is logged and changes nothing else.
export function takeTradeExam(st: AcademyState, citizenId: string, tick: number, score: number): AcademyState {
  const passed = score >= passMarkFor(st, citizenId);
  const exams = st.exams.concat([{ citizenId, category: TRADING_CATEGORY, tick, score, passed }]);
  if (!passed) return { ...st, exams };
  const cert: Certification = { citizenId, category: TRADING_CATEGORY, issuedTick: tick, expiresTick: tick + TRADE_CERT_TICKS, score };
  return { ...st, certs: { ...st.certs, [key(citizenId)]: cert }, exams };
}

// Full qualification run for one citizen: up to 3 attempts, stops on the first pass. Skips a citizen who is already certified.
export function qualifyTrader(st: AcademyState, citizenId: string, tick: number): AcademyState {
  if (isCertified(st, citizenId, TRADING_CATEGORY, tick)) return st;
  let s = st;
  for (let a = 1; a <= 3; a++) {
    const score = examScore(citizenId, TRADING_CATEGORY, a + s.exams.filter((e: ExamRecord) => e.citizenId === citizenId && e.category === TRADING_CATEGORY).length);
    s = takeTradeExam(s, citizenId, tick, score);
    if (s.certs[key(citizenId)] && s.certs[key(citizenId)].issuedTick === tick) break;
  }
  return s;
}
