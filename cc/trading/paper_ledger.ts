// Paper-trading sandbox ledger. Pure. Each team gets a virtual cash balance (default 50,000 EUR paper money) for risk-free
// strategy simulation. No real money, no broker, no exchange connection. Balances never go negative (enforced in debit).
export const PAPER_START_EUR = 50000;
export interface PaperAccount { team: string; cash: number; positions: Record<string, number>; realised: number; }
export interface PaperState { version: number; accounts: Record<string, PaperAccount>; log: { seq: number; team: string; kind: string; amount: number }[]; }
export const PAPER_VERSION = 1;
export function emptyPaper(): PaperState { return { version: PAPER_VERSION, accounts: {}, log: [] }; }

export function openAccount(s: PaperState, team: string): PaperState {
  if (s.accounts[team]) return s;
  return { ...s, accounts: { ...s.accounts, [team]: { team, cash: PAPER_START_EUR, positions: {}, realised: 0 } }, log: s.log.concat([{ seq: s.log.length + 1, team, kind: "OPEN", amount: PAPER_START_EUR }]) };
}

// Debit fails rather than going negative. Returns the new state.
export function debit(s: PaperState, team: string, amount: number, kind: string): PaperState {
  const a = s.accounts[team];
  if (!a) throw new Error("no paper account for " + team);
  if (amount <= 0) throw new Error("amount must be positive");
  if (a.cash < amount) throw new Error("insufficient paper cash for " + team);
  const acc = { ...a, cash: a.cash - amount };
  return { ...s, accounts: { ...s.accounts, [team]: acc }, log: s.log.concat([{ seq: s.log.length + 1, team, kind, amount: -amount }]) };
}

export function credit(s: PaperState, team: string, amount: number, kind: string): PaperState {
  const a = s.accounts[team];
  if (!a) throw new Error("no paper account for " + team);
  if (amount <= 0) throw new Error("amount must be positive");
  return { ...s, accounts: { ...s.accounts, [team]: { ...a, cash: a.cash + amount } }, log: s.log.concat([{ seq: s.log.length + 1, team, kind, amount }]) };
}

// Equity = cash plus marked positions. Prices map symbol to unit price in EUR.
export function equity(a: PaperAccount, prices: Record<string, number>): number {
  let v = a.cash;
  for (const sym of Object.keys(a.positions)) v += a.positions[sym] * (prices[sym] ?? 0);
  return v;
}
