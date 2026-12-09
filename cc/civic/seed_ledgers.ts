// Ledger rows from the recorded session files (debate_logs/ledger_S13.json, ledger_S14.json, ledger_S15.json). Values copied from those files.
import type { LedgerRow } from "./law_ledger.ts";
export const S13_ROWS: LedgerRow[] = [];
export const S14_ROWS: LedgerRow[] = [
  { no: 2, motionId: "M-016", title: "Gründung Distrikt D8 \"Update\"", outcome: "ANGENOMMEN", yes: 7, abstain: 13, sessionId: "S14" },
  { no: 4, motionId: "M-017", title: "KKH D2 Schutzklausel", outcome: "ANGENOMMEN", yes: 12, abstain: 6, sessionId: "S14" },
  { no: 8, motionId: "M-018", title: "Company-Hierarchie und Gründung Parlamentarix AG in D1", outcome: "ABGELEHNT", yes: 4, abstain: 10, sessionId: "S14" },
  { no: 6, motionId: "M-019", title: "System-Infrastruktur und Autonomie", outcome: "ANGENOMMEN", yes: 8, abstain: 8, sessionId: "S14" },
  { no: 6, motionId: "M-020", title: "Stadt-Leben und Ordnung", outcome: "ABGELEHNT", yes: 4, abstain: 12, sessionId: "S14" },
];
export const S15_ROWS: LedgerRow[] = [
  { no: "GBl. 019", motionId: "M-018B", title: "Company-Hierarchie und Parlamentarix AG in D1 (geaendert)", outcome: "ANGENOMMEN", yes: 11, no_votes: 3, abstain: 8, sessionId: "S15" },
  { no: "GBl. 020", motionId: "M-020A", title: "Stadt-Leben: Binnenwaehrung Credits, Daily News, Buerger-Petitionen (geaendert)", outcome: "ANGENOMMEN", yes: 8, no_votes: 1, abstain: 13, sessionId: "S15" },
  { no: "GBl. 021", motionId: "M-020B", title: "Justiz D6, Stadt-Kamera, Distrikt-Migration (geaendert)", outcome: "ANGENOMMEN", yes: 7, no_votes: 4, abstain: 11, sessionId: "S15" },
];
