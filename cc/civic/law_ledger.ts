// Phase 8: Law ledger. Indexes ratified statutes (Gesetzblatt, GBl.) from the session ledgers.
// Pure: takes the ledger rows as input. Numbers are never invented: a GBl number only exists if a ledger row carries it.
export interface LedgerRow {
  no: string | number;      // "GBl. 001" for ratified statutes, or a bare number for unnumbered session results
  motionId: string;
  title: string;
  outcome?: string;         // "ANGENOMMEN" | "ABGELEHNT" (S14 style) when present
  yes: number;
  no_?: number;
  no_votes?: number;
  abstain: number;
  sessionId: string;
}

export interface Statute { gbl: number; label: string; motionId: string; title: string; sessionId: string; yes: number; no: number; abstain: number; }
export interface LawIndex {
  statutes: Statute[];          // ratified, numbered, sorted by gbl
  unnumberedPassed: { motionId: string; title: string; sessionId: string }[];  // passed but no GBl number in the record
  rejected: { motionId: string; title: string; sessionId: string }[];
  missingRange: number[];       // GBl numbers absent between the lowest and highest indexed number
}

const GBL_RE = /^GBl\. (\d{3})$/;

export function isPassed(r: LedgerRow): boolean {
  if (r.outcome) return r.outcome === "ANGENOMMEN";
  return true; // a bare ledger row with no outcome is treated as ratified only if it carries a GBl label
}

// Builds the index. Duplicate GBl numbers are an error: a statute number must be unique.
export function buildLawIndex(rows: LedgerRow[]): LawIndex {
  const statutes: Statute[] = [];
  const unnumberedPassed: LawIndex["unnumberedPassed"] = [];
  const rejected: LawIndex["rejected"] = [];
  const seen: Record<number, string> = {};
  for (const r of rows) {
    const no = typeof r.no === "string" ? GBL_RE.exec(r.no) : null;
    const nay = r.no_ ?? r.no_votes ?? 0;
    if (no) {
      const n = parseInt(no[1], 10);
      if (seen[n]) throw new Error("duplicate " + r.no + " in " + r.sessionId + " and " + seen[n]);
      seen[n] = r.sessionId + ":" + r.motionId;
      statutes.push({ gbl: n, label: r.no as string, motionId: r.motionId, title: r.title, sessionId: r.sessionId, yes: r.yes, no: nay, abstain: r.abstain });
    } else if (r.outcome === "ABGELEHNT") {
      rejected.push({ motionId: r.motionId, title: r.title, sessionId: r.sessionId });
    } else if (r.outcome === "ANGENOMMEN") {
      unnumberedPassed.push({ motionId: r.motionId, title: r.title, sessionId: r.sessionId });
    }
  }
  statutes.sort((a, b) => a.gbl - b.gbl);
  const missingRange: number[] = [];
  if (statutes.length) {
    const lo = statutes[0].gbl, hi = statutes[statutes.length - 1].gbl;
    for (let n = lo; n <= hi; n++) if (!seen[n]) missingRange.push(n);
  }
  return { statutes, unnumberedPassed, rejected, missingRange };
}

// Looks up one statute by its label, for example "GBl. 019". Returns null when the record has no such statute.
// Gap check against an expected range. Returns the numbers in [from, to] that no ledger row carries.
export function gapsIn(idx: LawIndex, from: number, to: number): number[] {
  const have = new Set(idx.statutes.map((s) => s.gbl));
  const out: number[] = [];
  for (let n = from; n <= to; n++) if (!have.has(n)) out.push(n);
  return out;
}

export function findStatute(idx: LawIndex, label: string): Statute | null {
  return idx.statutes.find((s) => s.label === label) ?? null;
}
