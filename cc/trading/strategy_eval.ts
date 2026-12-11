// Strategy evaluation for paper trading. Pure. Backtests a simple moving-average cross on a price series and reports return and max drawdown.
export interface EvalResult { trades: number; returnPct: number; maxDrawdownPct: number; endEquity: number; }
export function sma(xs: number[], n: number, i: number): number | null {
  if (i + 1 < n) return null;
  let s = 0; for (let k = i - n + 1; k <= i; k++) s += xs[k];
  return s / n;
}
// Long when fast SMA is above slow SMA, flat otherwise. Starts from start cash, fully invested or flat.
export function backtestCross(prices: number[], fast: number, slow: number, start: number): EvalResult {
  let cash = start; let units = 0; let peak = start; let maxDd = 0; let trades = 0; let holding = false;
  for (let i = 0; i < prices.length; i++) {
    const f = sma(prices, fast, i); const s = sma(prices, slow, i);
    if (f !== null && s !== null) {
      if (f > s && !holding) { units = cash / prices[i]; cash = 0; holding = true; trades++; }
      else if (f <= s && holding) { cash = units * prices[i]; units = 0; holding = false; trades++; }
    }
    const eq = cash + units * prices[i];
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? (peak - eq) / peak * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }
  const end = cash + units * prices[prices.length - 1];
  return { trades, returnPct: (end - start) / start * 100, maxDrawdownPct: maxDd, endEquity: end };
}
