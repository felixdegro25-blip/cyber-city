// Tests for D10 Mercator re-certification cadence, progressive pass marks and the exchange gate. Run: js-exec /workspace/user/cc/trading/exchange_gate_test.ts
import { emptyAcademy, isCertified } from "../city/academy_exam.ts";
import { qualifyTrader, takeTradeExam, passMarkFor, TRADING_CATEGORY, TRADE_CERT_TICKS, MERCATOR_BASE_PASS, MERCATOR_PASS_CAP } from "./mercator_academy.ts";
import { enterExchange } from "./exchange_gate.ts";
const results: string[] = []; let failed = 0;
function check(n: string, f: () => void) { try { f(); results.push("PASS " + n); } catch (e) { failed++; results.push("FAIL " + n + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }
check("trading certificate lasts 48 ticks, not 96", () => {
  eq(TRADE_CERT_TICKS, 48, "constant");
  const st = takeTradeExam(emptyAcademy(), "C1", 10, 95);
  const c = st.certs["C1|" + TRADING_CATEGORY];
  eq(c.expiresTick, 58, "expiry");
});
check("certificate is valid before expiry and gone at expiry", () => {
  const st = takeTradeExam(emptyAcademy(), "C1", 10, 95);
  eq(isCertified(st, "C1", TRADING_CATEGORY, 57), true, "valid at 57");
  eq(isCertified(st, "C1", TRADING_CATEGORY, 58), false, "expired at 58");
});
check("first pass mark is the base 75", () => eq(passMarkFor(emptyAcademy(), "C1"), MERCATOR_BASE_PASS, "base"));
check("pass mark rises with each prior Mercator attempt", () => {
  let st = emptyAcademy();
  st = takeTradeExam(st, "C1", 1, 10);
  eq(passMarkFor(st, "C1"), 77, "after one attempt");
  st = takeTradeExam(st, "C1", 2, 10);
  eq(passMarkFor(st, "C1"), 79, "after two attempts");
});
check("pass mark is capped", () => {
  let st = emptyAcademy();
  for (let i = 0; i < 40; i++) st = takeTradeExam(st, "C1", i, 0);
  eq(passMarkFor(st, "C1"), MERCATOR_PASS_CAP, "cap");
});
check("a score that clears the base but not the raised bar fails", () => {
  let st = emptyAcademy();
  st = takeTradeExam(st, "C1", 1, 10);
  st = takeTradeExam(st, "C1", 2, 76);
  eq(st.exams[st.exams.length - 1].passed, false, "76 vs bar 79");
});
check("qualifyTrader does not re-certify an already certified citizen", () => {
  const a = qualifyTrader(emptyAcademy(), "CIT-002", 3);
  const b = qualifyTrader(a, "CIT-002", 4);
  eq(b.exams.length, a.exams.length, "no extra exams");
});
check("exchange gate denies an uncertified unit", () => {
  eq(enterExchange(emptyAcademy(), "U1", 5).allowed, false, "denied");
});
check("exchange gate admits a unit with a valid certificate", () => {
  const st = takeTradeExam(emptyAcademy(), "U1", 5, 95);
  eq(enterExchange(st, "U1", 6).allowed, true, "admitted");
});
check("exchange gate denies after the certificate expires", () => {
  const st = takeTradeExam(emptyAcademy(), "U1", 5, 95);
  eq(enterExchange(st, "U1", 53).allowed, false, "expired");
});
for (const r of results) console.log(r);
console.log(failed === 0 ? "EXCHANGE GATE TESTS PASSED (" + results.length + ")" : "EXCHANGE GATE TESTS FAILED: " + failed);
