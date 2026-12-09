// Currency and economy: Cyber-City Credits (CCC), wallets, append-only transaction ledger, shift wages, taxes, fines.
// Invariant: sum of all wallets (citizens plus TREASURY) equals total minted credits. Verified by verifyLedger.
import type { Citizen, Shift } from "../supervisor.ts";

export const CURRENCY_NAME = "Cyber-City Credits";
export const CURRENCY_CODE = "CCC";
export const TREASURY = "TREASURY";
export const WAGE_PER_SHIFT: Record<Shift, number> = { "Shift A": 120, "Shift B": 130, "Shift C": 150 };
export const TAX_RATE = 0.12;

export type TxKind = "WAGE" | "TAX" | "TRANSFER" | "FINE";
export interface Tx { seq: number; tick: number; kind: TxKind; from: string | null; to: string | null; amount: number; memo: string; }
export interface Ledger { wallets: Record<string, number>; treasury: number; minted: number; txs: Tx[]; seq: number; }

export class LedgerError extends Error {}

export function createLedger(): Ledger {
  return { wallets: {}, treasury: 0, minted: 0, txs: [], seq: 0 };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

// Core posting. from === null means minting (new money entering the system).
function post(l: Ledger, tick: number, kind: TxKind, from: string | null, to: string | null, amount: number, memo: string): Ledger {
  if (!Number.isFinite(amount) || amount <= 0) throw new LedgerError("amount must be a positive number");
  const wallets: Record<string, number> = { ...l.wallets };
  let minted = l.minted;
  if (from !== null) {
    const bal = wallets[from] ?? 0;
    if (bal < amount) throw new LedgerError("insufficient funds for " + from + ": " + bal + " < " + amount);
    wallets[from] = round2(bal - amount);
  } else {
    minted = round2(minted + amount);
  }
  if (to !== null) wallets[to] = round2((wallets[to] ?? 0) + amount);
  const seq = l.seq + 1;
  const tx: Tx = { seq, tick, kind, from, to, amount: round2(amount), memo };
  return { wallets, treasury: wallets[TREASURY] ?? 0, minted, txs: [...l.txs, tx], seq };
}

// Pays one shift's gross wage (minted), then moves the tax to the treasury. Returns the new ledger.
export function payShift(l: Ledger, c: Citizen, tick: number): Ledger {
  const gross = WAGE_PER_SHIFT[c.shift];
  const tax = round2(gross * TAX_RATE);
  const afterWage = post(l, tick, "WAGE", null, c.id, gross, c.shift + " wage");
  return post(afterWage, tick, "TAX", c.id, TREASURY, tax, "income tax " + (TAX_RATE * 100) + "%");
}

// Pays a job salary (gross, minted) and moves the income tax to the treasury. Used by the D9 labor market.
export function paySalary(l: Ledger, citizenId: string, gross: number, tick: number, memo: string): Ledger {
  const tax = round2(gross * TAX_RATE);
  const afterWage = post(l, tick, "WAGE", null, citizenId, gross, memo);
  return post(afterWage, tick, "TAX", citizenId, TREASURY, tax, "income tax " + (TAX_RATE * 100) + "%");
}

export function transfer(l: Ledger, from: string, to: string, amount: number, tick: number, memo = "transfer"): Ledger {
  if (from === to) throw new LedgerError("self transfer is not allowed");
  return post(l, tick, "TRANSFER", from, to, amount, memo);
}

// Charges a fine up to the citizen's balance. Returns the ledger unchanged when the balance is zero.
export function fine(l: Ledger, citizenId: string, amount: number, tick: number, memo: string): Ledger {
  const charge = round2(Math.min(amount, l.wallets[citizenId] ?? 0));
  if (charge <= 0) return l;
  return post(l, tick, "FINE", citizenId, TREASURY, charge, memo);
}

export function balanceOf(l: Ledger, id: string): number {
  return l.wallets[id] ?? 0;
}

export function verifyLedger(l: Ledger): boolean {
  const sum = Object.values(l.wallets).reduce((s, v) => s + v, 0);
  const noNegative = Object.values(l.wallets).every((v) => v >= 0);
  return Math.abs(sum - l.minted) < 0.01 && noNegative;
}
