// Daily newsletter: compiles the day's logs (incidents, migrations, ledger, referendum, petitions, justice) into one text edition.
import type { Incident } from "./incidents.ts";
import type { Move } from "./migration.ts";
import type { Tx } from "./economy.ts";
import type { ReferendumResult } from "./referendum.ts";

export interface DayLog { day: string; incidents: Incident[]; moves: Move[]; txs: Tx[]; referenda: ReferendumResult[]; petitionsFiled: number; justiceActions: number; }

export function compileNewsletter(log: DayLog): string {
  const lines: string[] = [];
  lines.push("CYBER-CITY DAILY NEWSLETTER - " + log.day);
  lines.push("");
  lines.push("Incidents: " + log.incidents.length + " (" + log.incidents.filter((i) => i.status === "RESOLVED").length + " resolved)");
  for (const i of log.incidents) lines.push("  - " + i.id + " " + i.kind + " in " + i.district + " severity " + i.severity + " [" + i.status + (i.squad ? ", " + i.squad : "") + "]");
  lines.push("Migration: " + log.moves.length + " citizen moves");
  const wages = log.txs.filter((t) => t.kind === "WAGE").reduce((s, t) => s + t.amount, 0);
  const taxes = log.txs.filter((t) => t.kind === "TAX").reduce((s, t) => s + t.amount, 0);
  lines.push("Economy: wages paid " + wages.toFixed(2) + " CCC, taxes collected " + taxes.toFixed(2) + " CCC");
  for (const r of log.referenda) lines.push("Referendum " + r.motionId + " \"" + r.title + "\": YES " + r.totals.yes + ", NO " + r.totals.no + ", ABSTAIN " + r.totals.abstain + " - " + (r.passed ? "PASSED" : "NOT PASSED"));
  lines.push("Petitions filed: " + log.petitionsFiled);
  lines.push("Justice actions (D6): " + log.justiceActions);
  return lines.join("\n");
}
