// Cron 06:20 Europe/Berlin: runs the daily plenary, auto-commits ratified statutes to the ledger, returns the summary text for Felix.
import { readState, writeState } from "/poke/automation-runtime.ts";
import type { Statute } from "./supervisor.ts";
import type { LedgerEntry } from "./parliament_schedule.ts";
import { commitStatutes, runPlenary, buildExecutiveSummary } from "./parliament_schedule.ts";

type ParlState = { [key: string]: unknown; day: number; ledger: LedgerEntry[] };

export async function automation() {
  const prev = readState();
  const day = prev && typeof prev === "object" && "day" in prev && typeof prev.day === "number" ? prev.day : 0;
  const ledger: LedgerEntry[] = prev && typeof prev === "object" && "ledger" in prev && Array.isArray(prev.ledger) ? prev.ledger : [];
  const priorStatutes: Statute[] = ledger.map((e) => e.statute);
  const sessionNumber = day + 1;
  const ts = new Date().toISOString();
  const session = runPlenary(sessionNumber, ts, priorStatutes);
  const nextLedger = commitStatutes(ledger, session.statutes);
  const committed = nextLedger.length - ledger.length;
  const state: ParlState = { day: sessionNumber, ledger: nextLedger };
  writeState(state);
  const dateLabel = new Date().toLocaleDateString("en-US", { timeZone: "Europe/Berlin", weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return buildExecutiveSummary(session, dateLabel, committed);
}
