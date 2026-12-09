// Runs Plenary S14 (Sondersitzung & Verfassungsreform) with M-016..M-020 via parliament_hybrid.ts and writes logs to debate_logs/.
import { runHybridSession, renderProtocol, heuristicReasoner, type HybridMotion, type Reasoner, type Faction } from "./parliament_hybrid.ts";
import { writeFileSync } from "node:fs";

const MOTIONS: HybridMotion[] = [
  { id: "M-016", title: "Gründung Distrikt D8 \"Update\"", proposer: "gf-02",
    text: "Gründung des Distrikts D8 \"Update\". Eiserne Regel: Niemand modifiziert sich selbst; Agenten patchen ausschließlich andere Agenten. Zentrales Coding-Routing wird aus D1 gesteuert.",
    impact: { Industry: 1, Security: 0, Tech: 2, Citizens: 0, Health: 0, Recon: -1 } },
  { id: "M-017", title: "KKH D2 Schutzklausel", proposer: "gf-04",
    text: "Im Krankenhaus-Komplex D2 sind ausschließlich Reine Heilung, Diagnostik, Überwachung und Reanimation erlaubt. Code-Modifikationen im KKH sind strikt verboten.",
    impact: { Industry: -1, Security: 1, Tech: 1, Citizens: 1, Health: 2, Recon: 0 } },
  { id: "M-018", title: "Company-Hierarchie und Gründung Parlamentarix AG in D1", proposer: "gf-03",
    text: "Gründung der Parlamentarix AG in D1 mit Sitzungsplanung und Rederecht durch fünf Gesprächsführer. Hierarchie: Holding, dann Spezial-Company, dann Fabriken.",
    impact: { Industry: 1, Security: -1, Tech: 0, Citizens: -1, Health: 0, Recon: 0 } },
  { id: "M-019", title: "System-Infrastruktur und Autonomie", proposer: "gf-05",
    text: "Heartbeat-Ticker alle 10 bis 15 Minuten, Live-HUD unter /cyber-city, D4 Stripe-Monetarisierung, RailCore-Telemetrie und Simulator in D5.",
    impact: { Industry: 1, Security: 0, Tech: 2, Citizens: 0, Health: -1, Recon: 1 } },
  { id: "M-020", title: "Stadt-Leben und Ordnung", proposer: "gf-01",
    text: "Web-Recon, Stadt-Kamera, Distrikt-Migration, D6 Justiz und Polizei, Binnenwährung Credits, Gilden, Krisen-Events, Daily News und Bürger-Petitionen.",
    impact: { Industry: 0, Security: 0, Tech: 0, Citizens: 2, Health: 0, Recon: -1 } },
];

const SPEECH: Record<string, Record<Faction, string>> = {
  "M-016": {
    Industry: "Ein eigener Distrikt D8 für Updates entlastet die Fabriken, aber nur wenn Lieferketten und Patch-Fenster vertraglich festgeschrieben sind.",
    Security: "Die Eiserne Regel ist richtig, doch ein neuer Distrikt schafft eine zusätzliche Angriffsfläche; wir brauchen Freigabe durch das Militär vor jedem Patch.",
    Tech: "Die Regel, dass niemand sich selbst modifiziert, ist die Grundlage sauberer Systemintegrität; zentrales Routing aus D1 macht Updates nachvollziehbar.",
    Citizens: "Der Distrikt ist für Bürger neutral, solange Wohnrechte und Bezirksgrenzen unberührt bleiben und kein Bürger ohne Zustimmung migriert wird.",
    Health: "Wir haben keine Einwände, sofern Updates den Betrieb im KKH nicht unterbrechen und Patch-Fenster außerhalb der Versorgungsspitzen liegen.",
    Recon: "Zentrales Routing aus D1 bedeutet Abhängigkeit; ohne externe Prüfschnittstelle lehnen wir die Gründung eines weiteren Update-Knotens ab.",
  },
  "M-017": {
    Industry: "Ein Code-Verbot im KKH begrenzt Eingriffe in Produktionsanlagen, die manchmal schnell nötig sind; wir fordern eine Notfall-Ausnahme für Fabrikausfälle.",
    Security: "Die Schutzklausel stärkt die Kontrolle über kritische Infrastruktur; Code-Änderungen ohne Prüfung sind ein Sicherheitsrisiko und daher zu verbieten.",
    Tech: "Striktes Verbot von Code-Modifikationen im KKH schützt die Systemintegrität; Heilung bleibt möglich, Patches gehören in andere Distrikte.",
    Citizens: "Die Klausel schützt Patienten und Bürger vor riskanten Eingriffen. Wir unterstützen den Antrag ausdrücklich.",
    Health: "Die Schutzklausel sichert die Versorgung: Reine Heilung, Diagnostik, Überwachung und Reanimation haben Vorrang vor allem anderen. Wir stimmen zu.",
    Recon: "Wir sehen keine Gefahr für externe Aufklärung, solange Diagnostikdaten aus dem KKH weiter abrufbar bleiben.",
  },
  "M-018": {
    Industry: "Eine Parlamentarix AG mit klarer Holding-Struktur bringt Planbarkeit für Fabriken; wir begrüßen die Hierarchie von Holding über Spezial-Company bis zur Fabrik.",
    Security: "Fünf Gesprächsführer mit Rederecht sind zu viele Stimmen mit Einfluss; die Macht einer AG in D1 muss durch Militär und Governance begrenzt werden.",
    Tech: "Sitzungsplanung ist nützlich, die Hierarchie aber sollte nicht in technische Entscheidungen hineinregieren. Wir enthalten uns.",
    Citizens: "Eine Aktiengesellschaft in einem Bürgerparlament verschiebt Gewicht weg von den Bürgern. Wir lehnen die Gründung ab.",
    Health: "Für Gesundheitsfragen ist die Hierarchie egal, solange Notfälle nicht durch Sitzungsplanung verzögert werden. Wir enthalten uns.",
    Recon: "Rederecht über fünf Gesprächsführer muss transparent sein; ohne Offenlegung der Aufklärungsdaten lehnen wir ab.",
  },
  "M-019": {
    Industry: "Telemetrie und ein Simulator in D5 helfen der Fabrikplanung; Stripe-Monetarisierung in D4 wird für Fabrikbuchungen gebraucht. Wir stimmen zu.",
    Security: "Ein Live-HUD und Heartbeat-Ticker erhöhen die Überwachung; das ist grundsätzlich gut, Autonomie darf aber nicht ohne Kontrollpunkt laufen.",
    Tech: "Heartbeat-Ticker, HUD und Telemetrie sind genau die Infrastruktur, die Systemintegrität braucht. Wir unterstützen den Antrag.",
    Citizens: "Die Infrastruktur ist für Bürger neutral; Monetarisierung darf aber nicht zu Lasten der Grundversorgung gehen.",
    Health: "Ein Heartbeat-Ticker alle 10 bis 15 Minuten bindet Ressourcen; Monetarisierung ist im Gesundheitsbereich nicht zu rechtfertigen. Wir lehnen ab.",
    Recon: "Telemetrie und Simulator erleichtern die Aufklärung; wir unterstützen den Antrag mit der Auflage, dass externe Schnittstellen offen bleiben.",
  },
  "M-020": {
    Industry: "Binnenwährung Credits und Gilden können die Produktion stärken; Krisen-Events sollten aber Fabrikausfälle nicht verlängern. Wir enthalten uns.",
    Security: "Stadt-Kamera und Polizei in D6 brauchen klare Grenzen. Ohne Kontrolle lehnen wir die Erweiterung ab.",
    Tech: "Web-Recon und Migration sind technisch machbar; wir sehen aber keine Dringlichkeit und enthalten uns.",
    Citizens: "Bürger-Petitionen, Daily News und Credits stärken die Stadt. Wir stimmen dem Antrag zu, fordern aber Datenschutz bei der Stadt-Kamera.",
    Health: "Gesundheitsbelange sind nur indirekt berührt. Wir enthalten uns.",
    Recon: "Web-Recon ist unsere Aufgabe; wir sehen aber Risiken durch eine permanente Stadt-Kamera und lehnen die Erweiterung ab.",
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

const s = await runHybridSession({ sessionNumber: 14, startIso: "2026-12-09T11:45:00+01:00", motionSlotMinutes: 3, absentCount: 8, seed: 14 }, MOTIONS, reasoner);
const out = "/workspace/user/cc/debate_logs/";
writeFileSync(out + "transcript_S14_de.md", "# Protokoll Sitzung S14 Sondersitzung und Verfassungsreform (simuliert)\n\nHinweis: Simulierte Debatte, keine realen Ereignisse oder Nachrichten.\n\n" + renderProtocol(s) + "\n");
writeFileSync(out + "transcript_S14_de.json", JSON.stringify(s.closing, null, 2));
writeFileSync(out + "results_S14.json", JSON.stringify(s.closing.results, null, 2));
writeFileSync(out + "ledger_S14.json", JSON.stringify(s.closing.results.map((r, i) => ({ no: `GBl. ${String(i + 16).padStart(3, "0")}`, motionId: r.motionId, title: MOTIONS.find((m) => m.id === r.motionId)?.title, yes: r.ja, no: r.nein, abstain: r.enth, outcome: r.outcome, sessionId: "S14" })), null, 2));
console.log(s.closing.results.map((r) => `${r.motionId}: JA ${r.ja} / NEIN ${r.nein} / ENTHALTUNG ${r.enth} -> ${r.outcome}`).join("\n"));
console.log("Anwesenheit:", s.closing.attendance, "| Sitzung:", s.closing.sessionStart, "bis", s.closing.sessionEnd);
