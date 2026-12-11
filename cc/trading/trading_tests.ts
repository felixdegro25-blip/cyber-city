// Tests for the Trade Hub modules. Run: js-exec /workspace/user/cc/trading/trading_tests.ts
import { emptyPaper, openAccount, debit, credit, equity, PAPER_START_EUR } from "./paper_ledger.ts";
import { emptyBook, submit } from "./order_book.ts";
import { backtestCross, sma } from "./strategy_eval.ts";
import { qualifyTrader, TRADING_CATEGORY } from "./mercator_academy.ts";
import { emptyAcademy, isCertified } from "../city/academy_exam.ts";
import { TRADE_HUB, assertPaperOnly, MARKET_RULES } from "./trade_hub.ts";
const results: string[] = []; let failed = 0;
function check(name: string, fn: () => void) { try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }
function throws(fn: () => unknown, m: string) { let t = false; try { fn(); } catch (e) { t = true; } if (!t) throw new Error(m + " should throw"); }

check("each team starts with exactly 50,000 EUR paper money", () => {
  const s = openAccount(emptyPaper(), "team-1");
  eq(s.accounts["team-1"].cash, 50000, "start cash");
  eq(PAPER_START_EUR, 50000, "constant");
});
check("opening an account twice does not reset its balance", () => {
  let s = openAccount(emptyPaper(), "team-1");
  s = debit(s, "team-1", 1000, "BUY");
  s = openAccount(s, "team-1");
  eq(s.accounts["team-1"].cash, 49000, "balance reset");
});
check("paper cash cannot go negative", () => {
  const s = openAccount(emptyPaper(), "team-1");
  throws(() => debit(s, "team-1", 60000, "BUY"), "overdraft");
});
check("debit and credit keep the ledger consistent", () => {
  let s = openAccount(emptyPaper(), "team-1");
  s = debit(s, "team-1", 2000, "BUY");
  s = credit(s, "team-1", 500, "SELL");
  eq(s.accounts["team-1"].cash, 48500, "cash");
  eq(s.log.reduce((a, l) => a + l.amount, 0), 48500, "log sums to cash");
});
check("equity marks positions to the supplied prices", () => {
  const a = { team: "t", cash: 1000, positions: { ABC: 10 }, realised: 0 };
  eq(equity(a, { ABC: 5 }), 1050, "equity");
});
check("order book fills a crossing buy against a resting sell at the resting price", () => {
  let b = emptyBook();
  b = submit(b, { id: "s1", team: "A", symbol: "X", side: "SELL", qty: 10, limit: 100 }).book;
  const r = submit(b, { id: "b1", team: "B", symbol: "X", side: "BUY", qty: 4, limit: 105 });
  eq(r.fills.length, 1, "fills");
  eq(r.fills[0].price, 100, "price is the resting price");
  eq(r.fills[0].qty, 4, "qty");
});
check("non-crossing orders rest on the book and do not fill", () => {
  let b = submit(emptyBook(), { id: "s1", team: "A", symbol: "X", side: "SELL", qty: 10, limit: 100 }).book;
  const r = submit(b, { id: "b1", team: "B", symbol: "X", side: "BUY", qty: 4, limit: 90 });
  eq(r.fills.length, 0, "fills");
  eq(r.book.bids.length, 1, "resting bid");
});
check("order book rejects zero quantity", () => {
  throws(() => submit(emptyBook(), { id: "x", team: "A", symbol: "X", side: "BUY", qty: 0, limit: 1 }), "zero qty");
});
check("simple moving average is correct", () => {
  eq(sma([1, 2, 3, 4], 2, 3) as number, 3.5, "sma");
  eq(sma([1, 2, 3], 5, 2), null, "insufficient data");
});
check("backtest on a steadily rising series is profitable and has no drawdown", () => {
  const p = Array.from({ length: 60 }, (_, i) => 100 + i);
  const r = backtestCross(p, 3, 8, 50000);
  eq(r.returnPct > 0, true, "return positive");
  eq(r.maxDrawdownPct, 0, "drawdown");
});
check("backtest reports a drawdown after a rally and reversal", () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + i);
  const down = Array.from({ length: 30 }, (_, i) => 129 - i * 2);
  const r = backtestCross(up.concat(down), 3, 8, 50000);
  eq(r.maxDrawdownPct > 0, true, "drawdown");
});
check("Mercator qualification issues a trading certification to a passing candidate", () => {
  const st = qualifyTrader(emptyAcademy(), "CIT-002", 3);
  eq(isCertified(st, "CIT-002", TRADING_CATEGORY, 4), true, "certified");
});
check("Mercator qualification refuses a candidate who does not reach the pass mark", () => {
  const st = qualifyTrader(emptyAcademy(), "CIT-001", 3);
  eq(isCertified(st, "CIT-001", TRADING_CATEGORY, 4), false, "must not certify");
});
check("trade hub is paper-only and assertion holds", () => {
  eq(MARKET_RULES.realMoney, false, "real money");
  eq(TRADE_HUB.sandboxEur, 50000, "sandbox");
  assertPaperOnly();
});
for (const r of results) console.log(r);
console.log(failed === 0 ? "TRADING TESTS PASSED (" + results.length + ")" : "TRADING TESTS FAILED: " + failed);
