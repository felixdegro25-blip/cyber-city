// Plenary S16 on the simulated pulse petitions (high-priority items D2, D6, D7, D9, D3). Simulated: no statutes are committed to the ledger.
import { runHybridSession, renderProtocol, heuristicReasoner, type HybridMotion, type Reasoner } from "./parliament_hybrid.ts";
import { writeFileSync } from "node:fs";

const MOTIONS: HybridMotion[] = [
  { id: "P-D2-01", title: "KKH-Kapazität und schnellere Burnout-Aufnahme (Puls, simuliert)", proposer: "pulse-D2",
    text: "Zusätzliche KKH-Kapazität in Spitzenzeiten an Schichtwechseln; verkürzte Zeit zwischen Burnout-Markierung und KKH-Aufnahme. Keine Codeänderung am KKH (M-017 Schutzklausel).",
    impact: { Industry: -1, Security: 0, Tech: 0, Citizens: 2, Health: 2, Recon: 0 } },
  { id: "P-D6-01", title: "Einspruchsverfahren gegen Ausgangssperren-Verstöße (Puls, simuliert)", proposer: "pulse-D6",
    text: "Bürger können einen Verstoß gegen die Ausgangssperre anfechten, bevor eine Geldbuße fällig wird. Bewährungsdauer wird geprüft.",
    impact: { Industry: 0, Security: 0, Tech: 0, Citizens: 2, Health: 0, Recon: 0 } },
  { id: "P-D7-01", title: "Schriftliche Begründung bei Militär-Audit-Ablehnung (Puls, simuliert)", proposer: "pulse-D7",
    text: "Jede Ablehnung eines WWW-Visums durch das Militär muss mit schriftlicher Missionsgrundlage begründet werden. Gate-Status wird allen Bezirken veröffentlicht.",
    impact: { Industry: 0, Security: -1, Tech: 0, Citizens: 1, Health: 0, Recon: 1 } },
  { id: "P-D9-01", title: "Nachtschicht-Lohn und Umschulung (Puls, simuliert)", proposer: "pulse-D9",
    text: "Prüfung einer Erhöhung des Lohns für Schicht C über 150 CCC. Finanzierung einer Umschulung für Bürger, deren Rolle automatisiert wird.",
    impact: { Industry: -1, Security: 0, Tech: 0, Citizens: 2, Health: 0, Recon: 0 } },
  { id: "P-D3-01", title: "Kleinere Lehrgruppen und Prüfungsrückmeldung (Puls, simuliert)", proposer: "pulse-D3",
    text: "Kleinere Lehrgruppen am Nexus Campus, damit jede Lehrkraft alle Auszubildenden betreuen kann. Teilnehmende Lehrkräfte erhalten Rückmeldung zu ihren Modulprüfungen.",
    impact: { Industry: -1, Security: 0, Tech: 1, Citizens: 1, Health: 0, Recon: 0 } },
];

const SPEECH: Record<string, Record<string, string>> = {
  "P-D2-01": { Industry: "Kapazität in Spitzenzeiten kostet Schichtzeit; wir stimmen nur zu, wenn Ausstoß nicht sinkt.", Security: "Keine Einwände, solange die Grenzsicherung unberührt bleibt.", Tech: "Die Änderung ist betrieblich, keine Codeänderung am KKH. Wir enthalten uns.", Citizens: "Schnellere Aufnahme schützt Bürger. Wir stimmen zu.", Health: "Dringend. Wir stimmen zu.", Recon: "Ohne Auswirkung auf Aufklärung. Wir enthalten uns." },
  "P-D6-01": { Industry: "Betrifft Produktion nur indirekt. Wir enthalten uns.", Security: "Ein Einspruch vor der Buße ist mit den Checks and Balances vereinbar. Wir stimmen zu.", Tech: "Technisch unkritisch. Wir enthalten uns.", Citizens: "Ein fairer Einspruch schützt Bürgerrechte. Wir stimmen zu.", Health: "Keine direkte Betroffenheit. Wir enthalten uns.", Recon: "Keine Einwände. Wir enthalten uns." },
  "P-D7-01": { Industry: "Keine direkte Betroffenheit. Wir enthalten uns.", Security: "Begründungspflicht schwächt das Militär nicht. Wir stimmen zu, sofern Sicherheitsdaten geschwärzt bleiben.", Tech: "Keine Einwände.", Citizens: "Transparenz ist wichtig. Wir stimmen zu.", Health: "Keine Betroffenheit. Wir enthalten uns.", Recon: "Veröffentlichung des Gate-Status unterstützen wir. Wir stimmen zu." },
  "P-D9-01": { Industry: "Lohnerhöhung in Schicht C erhöht Kosten. Wir stimmen dagegen.", Security: "Keine Einwände. Wir enthalten uns.", Tech: "Keine Einwände. Wir enthalten uns.", Citizens: "Nachtschicht und Umschulung sind wichtig. Wir stimmen zu.", Health: "Keine direkte Betroffenheit. Wir enthalten uns.", Recon: "Keine Einwände. Wir enthalten uns." },
  "P-D3-01": { Industry: "Kleinere Gruppen reduzieren Ausbildungskapazität. Wir stimmen dagegen.", Security: "Keine Einwände. Wir enthalten uns.", Tech: "Prüfungsrückmeldung verbessert Qualität. Wir stimmen zu.", Citizens: "Bessere Betreuung. Wir stimmen zu.", Health: "Keine Betroffenheit. Wir enthalten uns.", Recon: "Keine Einwände. Wir enthalten uns." },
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

const s = await runHybridSession({ sessionNumber: 16, startIso: "2026-12-09T21:00:00+01:00", motionSlotMinutes: 3, absentCount: 8, seed: 16 }, MOTIONS, reasoner);
const out = "/workspace/user/cc/debate_logs/";
writeFileSync(out + "transcript_S16_pulse_de.md", "# Protokoll Sitzung S16 (Puls-Anträge, SIMULIERT)\n\nHinweis: Die Eingaben stammen aus einem simulierten Puls, nicht von realen Bürgern oder Lehrkräften. Es wurden keine Gesetze in das GBl.-Verzeichnis übernommen.\n\n" + renderProtocol(s) + "\n");
writeFileSync(out + "results_S16_pulse.json", JSON.stringify(s.closing.results, null, 2));
console.log(renderProtocol(s));
