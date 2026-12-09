// Runs Plenary S15 (Wiederholungsabstimmung M-018B, M-020A, M-020B) via parliament_hybrid.ts and writes logs to debate_logs/.
import { runHybridSession, renderProtocol, heuristicReasoner, type HybridMotion, type Reasoner, type Faction } from "./parliament_hybrid.ts";
import { writeFileSync } from "node:fs";

const MOTIONS: HybridMotion[] = [
  { id: "M-018B", title: "Company-Hierarchie und Parlamentarix AG in D1 (geaendert)", proposer: "gf-03",
    text: "Gruendung der Parlamentarix AG in D1 mit Sitzungsplanung und Rederecht durch fuenf Gespraechsfuehrer. Hierarchie: Holding, dann Spezial-Company, dann Fabriken. Neu: Parlamentarische Kontrollkommission; rotierende Fuehrung unter den fuenf Gespraechsfuehrern; strikte Trennung: nur Logistik, keinerlei Einfluss auf technische Entscheidungen oder Buergerrechte.",
    impact: { Industry: 1, Security: 0, Tech: 1, Citizens: 0, Health: 0, Recon: 0 } },
  { id: "M-020A", title: "Stadt-Leben: Binnenwaehrung Credits, Daily News, Buerger-Petitionen (geaendert)", proposer: "gf-01",
    text: "Binnenwaehrung Credits, Gilden, Krisen-Events, Daily News und Buerger-Petitionen. Hochkonsensuale Punkte wurden abgetrennt; Datenschutzvorkehrungen wurden ergaenzt. Web-Recon und Stadt-Kamera sind nicht Teil dieses Antrags.",
    impact: { Industry: 0, Security: 0, Tech: 0, Citizens: 2, Health: 0, Recon: 0 } },
  { id: "M-020B", title: "Justiz D6, Stadt-Kamera, Distrikt-Migration (geaendert)", proposer: "gf-01",
    text: "D6 Justiz und Polizei mit strengen Checks and Balances; Stadt-Kamera mit strikten Datenschutzgrenzen; Distrikt-Migration gemaess den bestehenden Regeln.",
    impact: { Industry: 0, Security: 1, Tech: 0, Citizens: 1, Health: 0, Recon: -1 } },
];

const SPEECH: Record<string, Record<Faction, string>> = {
  "M-018B": {
    Industry: "Die Holding-Struktur bleibt planbar; die Trennung auf reine Logistik entlastet die Fabriken, wenn Rotation und Kontrollkommission Bestand haben.",
    Security: "Mit Kontrollkommission und Rotation ist die Machtkonzentration begrenzt. Wir stimmen zu, sofern das Militaer Mitglied der Kontrollkommission ist.",
    Tech: "Die strikte Trennung von Logistik und technischen Entscheidungen ist genau die Schutzklausel, die wir gefordert haben. Wir unterstuetzen den Antrag.",
    Citizens: "Mit Kontrollkommission und ohne Einfluss auf Buergerrechte ist die Gewichtung fuer Buerger vertretbar. Wir stimmen zu.",
    Health: "Solange Notfaelle nicht durch Sitzungsplanung verzoegert werden, enthalten wir uns nicht. Wir stimmen zu.",
    Recon: "Die Kontrollkommission schafft Transparenz; wir stimmen zu, sofern Aufklaerungsdaten offen gelegt werden.",
  },
  "M-020A": {
    Industry: "Credits und Gilden staerken die Produktion; Krisen-Events duerfen Fabrikausfaelle nicht verlaengern. Wir stimmen zu.",
    Security: "Die abgetrennten Konsenspunkte sind unproblematisch; die Datenschutzvorkehrungen sind wichtig. Wir stimmen zu.",
    Tech: "Daily News und Petitionen sind technisch unkritisch. Wir stimmen zu.",
    Citizens: "Buerger-Petitionen und Daily News staerken die Teilhabe, und der Datenschutz ist verankert. Wir stimmen zu.",
    Health: "Gesundheitsbelange sind nur indirekt betroffen. Wir enthalten uns.",
    Recon: "Die Trennung von Web-Recon und Stadt-Kamera nimmt unsere Einwaende auf. Wir stimmen zu.",
  },
  "M-020B": {
    Industry: "Die Migrationsregeln betreffen Produktion nur indirekt. Wir enthalten uns.",
    Security: "Checks and Balances fuer die D6-Polizei sind notwendig; die Kamera-Grenzen sind akzeptabel. Wir stimmen zu.",
    Tech: "Die Datenschutzgrenzen fuer die Kamera sind technisch umsetzbar. Wir stimmen zu.",
    Citizens: "Strenge Datenschutzgrenzen bei der Kamera und Kontrolle der Polizei schuetzen Buerger. Wir stimmen zu.",
    Health: "Wir enthalten uns, da Gesundheitsbelange kaum beruehrt sind.",
    Recon: "Eine Stadt-Kamera mit strikten Grenzen ist fuer die Aufklaerung ein Verlust, aber tragbar. Wir enthalten uns.",
  },
};

const base = heuristicReasoner();
const reasoner: Reasoner = {
  backend: "heuristic",
  async decide(m, motion, jitter) {
    const { choice } = await base.decide(m, motion, jitter);
    const speech = m.faction ? SPEECH[motion.id]?.[m.faction] ?? "Wir nehmen Stellung." : "Vorsitz: Der Antrag wird zur Abstimmung gestellt.";
    return { choice, speech };
  },
};

const s = await runHybridSession({ sessionNumber: 15, startIso: "2026-12-09T14:00:00+01:00", motionSlotMinutes: 3, absentCount: 8, seed: 15 }, MOTIONS, reasoner);
const out = "/workspace/user/cc/debate_logs/";
const gbl = ["019", "020", "021"];
writeFileSync(out + "transcript_S15_de.md", "# Protokoll Sitzung S15 Wiederholungsabstimmung (simuliert)\n\nHinweis: Simulierte Debatte, keine realen Ereignisse oder Nachrichten.\n\n" + renderProtocol(s) + "\n");
writeFileSync(out + "transcript_S15_de.json", JSON.stringify(s.closing, null, 2));
writeFileSync(out + "results_S15.json", JSON.stringify(s.closing.results, null, 2));
writeFileSync(out + "ledger_S15.json", JSON.stringify(s.closing.results.map((r, i) => ({ no: `GBl. ${gbl[i]}`, motionId: r.motionId, title: MOTIONS.find((m) => m.id === r.motionId)?.title, yes: r.ja, no: r.nein, abstain: r.enth, outcome: r.outcome, sessionId: "S15" })), null, 2));
console.log(s.closing.results.map((r) => `${r.motionId}: JA ${r.ja} / NEIN ${r.nein} / ENTHALTUNG ${r.enth} -> ${r.outcome}`).join("\n"));
console.log("Anwesenheit:", s.closing.attendance, "| Sitzung:", s.closing.sessionStart, "bis", s.closing.sessionEnd);
