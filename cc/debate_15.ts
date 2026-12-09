// Simulierte Debatte M-001 bis M-015 (Deutsch), 6 Fraktionen, 30 Abgeordnete. Schreibt Protokoll und Ledger nach debate_logs/. Keine Live-Daten.
import { writeFileSync, readFileSync, existsSync } from "fs";

const FACTIONS = ["Industry", "Security", "Tech", "Citizens", "Health", "Recon"] as const;
const FAK_DE: Record<string, string> = { Industry: "Industrie", Security: "Sicherheit", Tech: "Technik", Citizens: "Bürger", Health: "Gesundheit", Recon: "Aufklärung" };
const JUR_DE: Record<string, string> = {
  Industry: "Produktion, Lieferketten und Fabrikausstoß",
  Security: "Grenztor, Visa und militärische Prüfung",
  Tech: "Build-Pipeline, Schnittstellen und Systemintegrität",
  Citizens: "Bürgerrechte, Bezirke und Bevölkerungswohl",
  Health: "medizinische Versorgung, Absturzwiederherstellung und Ressourcen",
  Recon: "externe Aufklärung und API-Brücken",
};

// Stanz je Fraktion in Reihenfolge der FACTIONS: S = Zustimmung, O = Ablehnung, C = bedingt
const MOTIONS = [
  { id: "M-001", title: "Geschäftsordnung der Versammlung", text: "Redezeitregeln, Redeordnung und Abstimmungsverfahren der Versammlung werden festgelegt.", proposer: "gf-02", st: "CSSSCS",
    abw: "Feste Redezeiten sichern Ordnung, können aber schnelle Krisenentscheidungen verzögern.", fehler: "Die Frist für Abstimmungen fehlt im Entwurf; ohne sie kann eine Sitzung unbegrenzt laufen.", konsult: ["Industry", "Tech"] },
  { id: "M-002", title: "Doppelte Freigabe für WWW-Ausgänge", text: "Jeder WWW-Ausgangsvisum braucht die Freigabe durch Governance und Militär, bevor das Tor öffnet.", proposer: "gf-03", st: "OSCOCS",
    abw: "Doppelprüfung erhöht die Sicherheit, verlangsamt aber Ausgänge für Notfälle und Versorgung.", fehler: "Das Visum läuft in der Prüfzeit ab, wenn die zweite Freigabe ausbleibt; die Ablauflogik ist unklar.", konsult: ["Security", "Health"] },
  { id: "M-003", title: "Gesundheitsvorrang bei Wiederherstellung", text: "Gesundheitsdelegierte erhalten Vorrang bei Absturz- und Speicherleck-Wiederherstellungsplänen im Bezirk D2.", proposer: "gf-04", st: "OCCSCC",
    abw: "Vorrang rettet Leben und Systeme schneller, benachteiligt aber Produktionsaufträge im selben Bezirk.", fehler: "Der Entwurf definiert nicht, wer bei gleichzeitigen Gesundheits- und Sicherheitsfällen entscheidet.", konsult: ["Health", "Industry"] },
  { id: "M-004", title: "Pflichtprüfung von Build-Artefakten", text: "Jedes Build-Artefakt wird vor dem Deployment durch eine automatisierte Prüfung und einen Review-Schritt geprüft.", proposer: "gf-05", st: "CSSCSS",
    abw: "Mehr Prüfung senkt Fehlerrisiken, verlängert aber die Auslieferung und kostet Durchsatz.", fehler: "Der Review-Schritt kann bei leerem Prüfpool blockieren; es fehlt ein Eskalationspfad.", konsult: ["Tech", "Security"] },
  { id: "M-005", title: "Einsichtsrecht der Bürger in Protokolle", text: "Bürger erhalten Einsicht in alle Protokolle der Versammlung, mit Schwärzung sicherheitsrelevanter Passagen.", proposer: "gf-01", st: "OOCSSC",
    abw: "Transparenz stärkt Vertrauen, Schwärzungen können aber zu willkürlicher Auslegung führen.", fehler: "Die Schwärzungsregel ist nicht eindeutig; zwei Protokollführer könnten unterschiedlich entscheiden.", konsult: ["Citizens", "Security"] },
  { id: "M-006", title: "Schutzkontingent für Produktionsausfälle", text: "Ein Teil der Fabrikkapazität wird als Reserve für Produktionsausfälle gesperrt.", proposer: "gf-02", st: "SCOOCC",
    abw: "Die Reserve sichert Ausfallsicherheit, senkt aber kurzfristig die Ausstoßzahlen.", fehler: "Die Höhe der Reserve ist nicht begründet; ein Schwellenwert fehlt.", konsult: ["Industry", "Citizens"] },
  { id: "M-007", title: "Begrenzung externer API-Brücken", text: "Externe API-Brücken werden auf eine feste Anzahl pro Bezirk begrenzt und jährlich geprüft.", proposer: "gf-03", st: "CSSOOS",
    abw: "Begrenzung reduziert Angriffsfläche, bremst aber die Aufklärung und Integrationen.", fehler: "Eine Brücke über dem Limit wird nicht automatisch geschlossen; der Entwurf nennt keine Durchsetzung.", konsult: ["Recon", "Tech"] },
  { id: "M-008", title: "Notfall-Freigabe bei Gesundheitsgefahr", text: "Bei unmittelbarer Gesundheitsgefahr kann die Gesundheitsdelegation Tore und Ausgänge ohne doppelte Freigabe öffnen.", proposer: "gf-04", st: "OCCSSC",
    abw: "Schnelle Öffnung rettet Leben, eröffnet aber Missbrauchsmöglichkeiten für Gesundheitsbegründungen.", fehler: "Die Definition der unmittelbaren Gefahr ist unscharf; eine Nachprüfung fehlt.", konsult: ["Health", "Security"] },
  { id: "M-009", title: "Verpflichtende Rotation der Lehrkräfte", text: "Lehrkräfte rotieren alle zwölf Monate zwischen Lehrfächern, um Wissensmonopole zu verhindern.", proposer: "gf-05", st: "SCCSOC",
    abw: "Rotation verbreitet Wissen, unterbricht aber Ausbildungsreihen und Fachtiefe.", fehler: "Die Ausbildungsreihen der Schüler werden durch die Rotation mitten im Kurs unterbrochen.", konsult: ["Citizens", "Tech"] },
  { id: "M-010", title: "Transparenz bei Zugriffsprotokollen", text: "Alle Zugriffe auf Systeme werden in ein öffentlich einsehbares Protokoll geschrieben.", proposer: "gf-02", st: "OSSSCO",
    abw: "Offenlegung schafft Kontrolle, gefährdet aber verdeckte Operationen der Aufklärung.", fehler: "Persönliche Daten in den Zugriffsprotokollen wären ohne Anonymisierung sichtbar.", konsult: ["Recon", "Citizens"] },
  { id: "M-011", title: "Budget für Aufklärungsmissionen", text: "Ein fester Anteil des Haushalts wird für Aufklärungsmissionen außerhalb der Stadt bereitgestellt.", proposer: "gf-03", st: "SOCOCS",
    abw: "Aufklärung liefert frühe Warnungen, bindet aber Mittel, die Gesundheit und Produktion fehlen.", fehler: "Die Mission hat kein Abbruchkriterium; Kosten könnten ohne Rechenschaft steigen.", konsult: ["Recon", "Health"] },
  { id: "M-012", title: "Kündigungsschutz bei hoher Auslastung", text: "Arbeiter in Fabriken mit hoher Auslastung dürfen nicht versetzt werden, bis die Auslastung unter 80 Prozent fällt.", proposer: "gf-04", st: "OSCOSC",
    abw: "Schutz stabilisiert Arbeiter, blockiert aber Umverteilung in Engpassbereiche.", fehler: "Die Auslastung wird nicht eindeutig gemessen; es gibt zwei konkurrierende Kennzahlen.", konsult: ["Industry", "Citizens"] },
  { id: "M-013", title: "Automatische Sperre bei Anomalien", text: "Bei erkannter Anomalie werden betroffene Systeme automatisch gesperrt, bis ein Prüfer freigibt.", proposer: "gf-05", st: "CSSCSS",
    abw: "Automatische Sperre verhindert Schäden, kann aber harmlose Abweichungen zu Ausfällen machen.", fehler: "Ein Fehlalarm kann ganze Bezirke lahmlegen; eine Schwelle und Rückfallebene fehlen.", konsult: ["Tech", "Health"] },
  { id: "M-014", title: "Einheitliche Ausgangszeiten für Bezirke", text: "Alle Bezirke erhalten einheitliche Ausgangszeiten, unabhängig von Schicht und Tätigkeit.", proposer: "gf-01", st: "OSCSCC",
    abw: "Einheitliche Zeiten vereinfachen Planung, ignorieren aber Schichtarbeit und Notdienste.", fehler: "Schichtwechsel A, B und C liegen außerhalb der festgelegten Zeiten; der Entwurf erwähnt sie nicht.", konsult: ["Citizens", "Industry"] },
  { id: "M-015", title: "Ratifizierung des Kodex für KI-Agenten", text: "Der Verhaltenskodex für KI-Agenten wird ratifiziert, mit Pflichtprotokoll jeder Entscheidung.", proposer: "gf-02", st: "CSSSSC",
    abw: "Ein Kodex schafft Verlässlichkeit, Pflichtprotokolle erhöhen aber den Verwaltungsaufwand.", fehler: "Der Kodex verlangt Protokollierung, definiert aber nicht, wie lange Protokolle aufbewahrt werden.", konsult: ["Tech", "Security"] },
];

const TS0 = Date.parse("2026-12-09T10:05:00.000Z");
let seq = 0;
const transcript: { seq: number; ts: string; speaker: string; kind: string; text: string }[] = [];
function say(speaker: string, kind: string, text: string) {
  seq++;
  transcript.push({ seq, ts: new Date(TS0 + seq * 20000).toISOString(), speaker, kind, text });
}

const stanzText = (f: string, st: string, m: string) => {
  if (st === "S") return `Wir unterstützen ${m}, sofern ${JUR_DE[f]} geschützt bleibt.`;
  if (st === "O") return `Wir lehnen ${m} ab, weil ${JUR_DE[f]} dadurch gefährdet wird.`;
  return `Wir stimmen ${m} nur bedingt zu: Für ${JUR_DE[f]} braucht es eine Ausnahmeregel.`;
};

const yes = (st: string) => st;
const results: any[] = [];
const ledger: any[] = [];

say("gf-01", "PROTOCOL", "Sitzung S13 eröffnet: Tagesplenum 13, Gesamtdebatte über M-001 bis M-015. Vorsitz: gf-01. Protokollführer: sf-01, sf-02, sf-03. Alle Redebeiträge werden auf Deutsch protokolliert.");
say("gf-01", "PROTOCOL", "Verfahren: Antrag, Debatte, Abstimmung, Ratifizierung. Stimmen sind JA, NEIN oder ENTHALTUNG. Ein Antrag gilt als angenommen, wenn JA die NEIN-Stimmen übersteigt.");

for (const m of MOTIONS) {
  say("gf-01", "PROTOCOL", `Antrag ${m.id}: ${m.title}. ${m.text} Antragsteller: ${m.proposer}.`);
  say(m.proposer, "MOTION", `Antrag ${m.id}: ${m.title}. ${m.text}`);
  // Debatte
  FACTIONS.forEach((f, i) => {
    say("dl-" + f.toLowerCase() + "-1", "SPEECH", `[${FAK_DE[f]}] ${stanzText(f, m.st[i], m.id)}`);
  });
  say("dl-tech-1", "SPEECH", `Fehlerhinweis zu ${m.id}: ${m.fehler}`);
  say("dl-security-1", "SPEECH", `Abwägung zu ${m.id}: ${m.abw}`);
  say("dl-citizens-1", "CONSULT", `Konsultation: ${FAK_DE[m.konsult[0]]} und ${FAK_DE[m.konsult[1]]} wurden vor der Abstimmung zu ${m.id} konsultiert.`);
  // Abstimmung
  let Y = 0, N = 0, A = 0;
  const votes: Record<string, string> = {};
  FACTIONS.forEach((f, i) => {
    for (let j = 1; j <= 5; j++) {
      const id = "dl-" + f.toLowerCase() + "-" + j;
      const st = m.st[i];
      const v = st === "S" ? "JA" : st === "O" ? "NEIN" : (j <= 3 ? "JA" : "ENTHALTUNG");
      votes[id] = v;
      if (v === "JA") Y++; else if (v === "NEIN") N++; else A++;
    }
  });
  say("gf-01", "VOTE_CALL", `Abstimmung über ${m.id} wird eröffnet. Delegierte stimmen JA, NEIN oder ENTHALTUNG.`);
  const passed = Y > N;
  const scribe = ["sf-01", "sf-02", "sf-03"][(results.length) % 3];
  say(scribe, "VOTE_RESULT", `Ergebnis ${m.id}: JA ${Y}, NEIN ${N}, ENTHALTUNG ${A}. ${passed ? "ANGENOMMEN" : "ABGELEHNT"}.`);
  if (passed) {
    const no = "GBl. " + String(ledger.length + 1).padStart(3, "0");
    ledger.push({ no, motionId: m.id, title: m.title, text: m.text, yes: Y, no_: N, abstain: A, sessionId: "S13", recordedBy: scribe });
    say(scribe, "RATIFY", `Gesetz ${no} ratifiziert: ${m.title}.`);
  }
  results.push({ motion: m.id, title: m.title, yes: Y, no: N, abstain: A, outcome: passed ? "ANGENOMMEN" : "ABGELEHNT", votes: undefined });
}

const passedCount = results.filter((r) => r.outcome === "ANGENOMMEN").length;
say("gf-01", "PROTOCOL", `Sitzung S13 geschlossen. Angenommen: ${passedCount} von 15. Abgelehnt: ${15 - passedCount}.`);

const out = "/workspace/user/cc/debate_logs/";
writeFileSync(out + "transcript_S13_de.json", JSON.stringify(transcript, null, 2));
writeFileSync(out + "results_S13.json", JSON.stringify(results, null, 2));
writeFileSync(out + "ledger_S13.json", JSON.stringify(ledger, null, 2));
const md = ["# Protokoll Sitzung S13 (simuliert)", "", "Hinweis: Simulierte Debatte, keine realen Ereignisse oder Nachrichten.", ""]
  .concat(transcript.map((t) => `- [${t.seq}] ${t.speaker} (${t.kind}): ${t.text}`)).join("\n");
writeFileSync(out + "transcript_S13_de.md", md);
console.log(JSON.stringify({ transcriptEntries: transcript.length, passedCount, results: results.map(({ votes, ...r }) => r) }, null, 2));
