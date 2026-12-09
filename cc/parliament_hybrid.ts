// Hybrid Parliament Engine: paced plenary (virtual or real wait per motion slot) with per-delegate reasoning (LLM when configured, deterministic heuristic otherwise). Output is German.
import { PARLIAMENT_ROSTER, PARL_FACTIONS, PARL_CHAIR, PARL_SCRIBES, type ParlMember, type Faction } from "./supervisor.ts";

export type Choice = "JA" | "NEIN" | "ENTHALTUNG";
export type Backend = "llm" | "heuristic";

export interface HybridMotion {
  id: string;
  title: string;
  text: string;
  proposer: string;
  // Reasoned impact per faction: -2 (strongly opposed) .. +2 (strongly supported)
  impact: Record<Faction, number>;
}

export interface HybridLlmConfig { url: string; apiKey: string; model: string; }

export interface HybridConfig {
  sessionNumber: number;
  startIso: string;              // e.g. "2026-12-09T11:30:00+01:00"
  motionSlotMinutes: number;     // pacing per motion (2-3 recommended)
  absentCount: number;           // absent delegates out of 30 (38 seats total)
  seed: number;
  llm?: HybridLlmConfig;
  // Optional real-time waiter. If omitted, pacing is virtual (timestamps only, no waiting).
  wait?: (ms: number) => Promise<void>;
}

export interface AgendaItem { motionId: string; title: string; startIso: string; endIso: string; vote: boolean; }
export interface Agenda {
  sessionName: string; sessionNumber: number; dateLabel: string; startTime: string; scheduledMinutes: number;
  topics: string[]; scheduledVotes: string[]; invitedDelegates: number; invited: string[];
  timeline: AgendaItem[];
}
export interface Dispatch { iso: string; motionId: string | null; kind: "LAGE" | "DEBATTE" | "ABSTIMMUNG" | "ERGEBNIS"; text: string; }
export interface VoteRecord { motionId: string; ja: number; nein: number; enth: number; outcome: "ANGENOMMEN" | "ABGELEHNT"; votes: Record<string, Choice>; backend: Backend; }
export interface TranscriptLine { seq: number; iso: string; speaker: string; kind: string; text: string; }
export interface ClosingProtocol {
  sessionStart: string; sessionEnd: string; sessionName: string; sessionNumber: number;
  attendance: string; attendancePresent: string[]; topicBullets: string[]; results: VoteRecord[];
  redeprotokoll: TranscriptLine[];
}
export interface HybridSession { agenda: Agenda; dispatches: Dispatch[]; closing: ClosingProtocol; }

export const MOTIONS_DE: HybridMotion[] = [
  { id: "M-001", title: "Geschäftsordnung der Versammlung", text: "Redezeiten, Redeordnung und Abstimmungsverfahren werden festgelegt.", proposer: "gf-02",
    impact: { Industry: 1, Security: 1, Tech: -1, Citizens: 1, Health: 0, Recon: 0 } },
  { id: "M-002", title: "Doppelte Freigabe für WWW-Ausgänge", text: "Jeder WWW-Ausgangsvisum braucht die Freigabe durch Governance und Militär.", proposer: "gf-03",
    impact: { Industry: -1, Security: 2, Tech: 0, Citizens: -1, Health: -1, Recon: 1 } },
  { id: "M-003", title: "Gesundheitsvorrang bei Wiederherstellung", text: "Gesundheitsdelegierte erhalten Vorrang bei Wiederherstellungsplänen im Bezirk D2.", proposer: "gf-04",
    impact: { Industry: -1, Security: 0, Tech: 1, Citizens: 1, Health: 2, Recon: 0 } },
  { id: "M-004", title: "Pflichtprüfung von Build-Artefakten", text: "Jedes Build-Artefakt wird vor dem Deployment automatisiert geprüft und einem Review unterzogen.", proposer: "gf-05",
    impact: { Industry: -1, Security: 1, Tech: 2, Citizens: 0, Health: 0, Recon: 0 } },
  { id: "M-005", title: "Einsichtsrecht der Bürger in Protokolle", text: "Bürger erhalten Einsicht in alle Protokolle, sicherheitsrelevante Passagen werden geschwärzt.", proposer: "gf-01",
    impact: { Industry: 0, Security: -2, Tech: 0, Citizens: 2, Health: 0, Recon: -1 } },
];

const FAK_DE: Record<Faction, string> = { Industry: "Industrie", Security: "Sicherheit", Tech: "Technik", Citizens: "Bürger", Health: "Gesundheit", Recon: "Aufklärung" };
const JUR_DE: Record<Faction, string> = {
  Industry: "Produktion, Lieferketten und Fabrikausstoß", Security: "Grenztor, Visa und militärische Prüfung",
  Tech: "Build-Pipeline, Schnittstellen und Systemintegrität", Citizens: "Bürgerrechte, Bezirke und Bevölkerungswohl",
  Health: "medizinische Versorgung, Absturzwiederherstellung und Ressourcen", Recon: "externe Aufklärung und API-Brücken",
};
function jurDe(m: ParlMember): string { return m.faction ? JUR_DE[m.faction] : "Agenda und Redeordnung"; }
const WEEKDAYS_DE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
const MONTHS_DE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Deterministic PRNG (mulberry32): same seed, same run.
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function berlinParts(d: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", year: "numeric", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d)) out[p.type] = p.value;
  return out;
}

export function germanDate(d: Date): string {
  const p = berlinParts(d);
  const wd = WEEKDAYS_EN.indexOf(p.weekday ?? "");
  return `${WEEKDAYS_DE[wd] ?? ""}, ${Number(p.day)}. ${MONTHS_DE[Number(p.month) - 1] ?? ""} ${p.year ?? ""}`;
}

export function berlinTime(d: Date): string {
  const p = berlinParts(d);
  return `${p.hour ?? "00"}:${p.minute ?? "00"} Uhr`;
}

// Reasoning backend contract. LLM when configured, heuristic otherwise.
export interface Reasoner {
  backend: Backend;
  decide(m: ParlMember, motion: HybridMotion, jitter: number): Promise<{ choice: Choice; speech: string }>;
}

export function heuristicReasoner(): Reasoner {
  return {
    backend: "heuristic",
    decide(m, motion, jitter) {
      const f = m.faction;
      const score = (f ? motion.impact[f] : 0) + jitter;
      const choice: Choice = score >= 1 ? "JA" : score <= -1 ? "NEIN" : "ENTHALTUNG";
      const why = choice === "JA" ? `unterstützen ${motion.id}, sofern ${jurDe(m)} geschützt bleibt`
        : choice === "NEIN" ? `lehnen ${motion.id} ab, weil ${jurDe(m)} dadurch gefährdet wird`
        : `enthalten uns zu ${motion.id}, da für ${jurDe(m)} eine Ausnahmeregel nötig ist`;
      return Promise.resolve({ choice, speech: `Für die Fraktion ${f ? FAK_DE[f] : "Präsidium"}: Wir ${why}.` });
    },
  };
}

function isChoice(v: unknown): v is Choice { return v === "JA" || v === "NEIN" || v === "ENTHALTUNG"; }

// Narrow an untyped LLM JSON payload at runtime (no casts).
export function parseLlmReply(body: unknown): { choice: Choice; speech: string } | null {
  if (typeof body !== "object" || body === null || !("choices" in body)) return null;
  const choices = body.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first: unknown = choices[0];
  if (typeof first !== "object" || first === null || !("message" in first)) return null;
  const message = first.message;
  if (typeof message !== "object" || message === null || !("content" in message) || typeof message.content !== "string") return null;
  const parsed: unknown = JSON.parse(message.content);
  if (typeof parsed !== "object" || parsed === null || !("choice" in parsed) || !("speech" in parsed)) return null;
  if (!isChoice(parsed.choice) || typeof parsed.speech !== "string") return null;
  return { choice: parsed.choice, speech: parsed.speech };
}

export function llmReasoner(cfg: HybridLlmConfig, fallback: Reasoner): Reasoner {
  return {
    backend: "llm",
    async decide(m, motion, jitter) {
      try {
        const prompt = `Du bist ${m.name}, Abgeordneter der Fraktion ${m.faction ? FAK_DE[m.faction] : "Präsidium"}. Zuständigkeit: ${jurDe(m)}. ` +
          `Antrag ${motion.id}: ${motion.title}. ${motion.text} Entscheide im Sinne deiner Fraktion (Stimmungstendenz ${jitter}). ` +
          `Antworte NUR als JSON {"choice":"JA"|"NEIN"|"ENTHALTUNG","speech":"<ein Satz auf Deutsch>"}.`;
        const res = await fetch(cfg.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify({ model: cfg.model, messages: [{ role: "user", content: prompt }], temperature: 0.3 }),
        });
        if (!res.ok) return fallback.decide(m, motion, jitter);
        const reply = parseLlmReply(await res.json());
        return reply ?? fallback.decide(m, motion, jitter);
      } catch {
        return fallback.decide(m, motion, jitter);
      }
    },
  };
}

export function buildAgenda(cfg: HybridConfig, motions: HybridMotion[], invited: ParlMember[], startDate: Date): Agenda {
  const slot = cfg.motionSlotMinutes * 60000;
  const timeline: AgendaItem[] = [];
  let t = startDate.getTime();
  timeline.push({ motionId: "-", title: "Eröffnung und Anwesenheitsfeststellung", startIso: new Date(t).toISOString(), endIso: new Date(t + 60000).toISOString(), vote: false });
  t += 60000;
  for (const m of motions) {
    timeline.push({ motionId: m.id, title: m.title, startIso: new Date(t).toISOString(), endIso: new Date(t + slot).toISOString(), vote: true });
    t += slot;
  }
  timeline.push({ motionId: "-", title: "Schlussprotokoll", startIso: new Date(t).toISOString(), endIso: new Date(t + 60000).toISOString(), vote: false });
  t += 60000;
  return {
    sessionName: `Tagesplenum ${cfg.sessionNumber}`, sessionNumber: cfg.sessionNumber,
    dateLabel: germanDate(startDate), startTime: berlinTime(startDate),
    scheduledMinutes: Math.round((t - startDate.getTime()) / 60000),
    topics: motions.map((m) => `${m.id} ${m.title}`), scheduledVotes: motions.map((m) => m.id),
    invitedDelegates: invited.length, invited: invited.map((m) => m.id), timeline,
  };
}

export async function runHybridSession(cfg: HybridConfig, motions: HybridMotion[] = MOTIONS_DE, reasoner?: Reasoner): Promise<HybridSession> {
  const fallback = heuristicReasoner();
  const r: Reasoner = reasoner ?? (cfg.llm ? llmReasoner(cfg.llm, fallback) : fallback);
  const rand = makeRng(cfg.seed);
  const invited = PARLIAMENT_ROSTER; // 38 seats: 30 Abgeordnete, 5 Gesprächsführer, 3 Schriftführer
  const start = new Date(cfg.startIso);
  const agenda = buildAgenda(cfg, motions, invited, start);
  const wait = cfg.wait ?? (() => Promise.resolve());

  // Attendance: seeded absences among delegates only; leaders and scribes always present.
  const delegates = invited.filter((m) => m.kind === "DELEGATE");
  const absent = new Set<string>();
  const target = Math.min(cfg.absentCount, delegates.length);
  while (absent.size < target) absent.add(delegates[Math.floor(rand() * delegates.length)].id);
  const present = invited.filter((m) => !absent.has(m.id));
  const presentDelegates = present.filter((m) => m.kind === "DELEGATE");
  const attendance = `${present.length} von ${invited.length}`;

  const dispatches: Dispatch[] = [];
  const redeprotokoll: TranscriptLine[] = [];
  const results: VoteRecord[] = [];
  let seq = 0;
  const say = (iso: string, speaker: string, kind: string, text: string) => { seq++; redeprotokoll.push({ seq, iso, speaker, kind, text }); };

  say(start.toISOString(), PARL_CHAIR, "PROTOKOLL", `Sitzung ${agenda.sessionName} eröffnet am ${agenda.dateLabel} um ${agenda.startTime}. Vorsitz: ${PARL_CHAIR}. Protokollführer: ${PARL_SCRIBES.join(", ")}. Anwesend: ${attendance} Sitze.`);
  dispatches.push({ iso: start.toISOString(), motionId: null, kind: "LAGE", text: `Lagebericht 1: Sitzung eröffnet, ${attendance} Sitze besetzt. Beschlussfähigkeit gegeben.` });

  let clock = start.getTime() + 60000;
  for (const m of motions) {
    const slot = cfg.motionSlotMinutes * 60000;
    const third = slot / 3;
    const iso0 = new Date(clock).toISOString();
    say(iso0, PARL_CHAIR, "PROTOKOLL", `Antrag ${m.id}: ${m.title}. ${m.text} Antragsteller: ${m.proposer}.`);
    dispatches.push({ iso: iso0, motionId: m.id, kind: "DEBATTE", text: `Lagebericht: Antrag ${m.id} (${m.title}) wird behandelt. Antragsteller ${m.proposer}.` });
    await wait(third);
    clock += third;

    // Debate: one statement per faction, reasoned by the backend.
    for (const f of PARL_FACTIONS) {
      const rep = presentDelegates.find((d) => d.faction === f);
      if (!rep) continue;
      const sp = await r.decide(rep, m, 0);
      say(new Date(clock).toISOString(), rep.id, "REDE", sp.speech);
    }
    await wait(third);
    clock += third;

    // Vote: every present delegate decides; a seeded tendency lets individuals differ within a faction.
    const voteIso = new Date(clock).toISOString();
    dispatches.push({ iso: voteIso, motionId: m.id, kind: "ABSTIMMUNG", text: `Abstimmung über ${m.id} wird eröffnet. Stimmen: JA, NEIN oder ENTHALTUNG.` });
    const votes: Record<string, Choice> = {};
    for (const d of presentDelegates) {
      const jitter = rand() < 0.2 ? (rand() < 0.5 ? -1 : 1) : 0;
      const { choice } = await r.decide(d, m, jitter);
      votes[d.id] = choice;
    }
    const counts = Object.values(votes);
    const ja = counts.filter((v) => v === "JA").length;
    const nein = counts.filter((v) => v === "NEIN").length;
    const enth = counts.filter((v) => v === "ENTHALTUNG").length;
    const outcome: VoteRecord["outcome"] = ja > nein ? "ANGENOMMEN" : "ABGELEHNT";
    results.push({ motionId: m.id, ja, nein, enth, outcome, votes, backend: r.backend });
    say(voteIso, PARL_SCRIBES[results.length % PARL_SCRIBES.length], "ABSTIMMUNG", `Ergebnis ${m.id}: JA ${ja}, NEIN ${nein}, ENTHALTUNG ${enth}. ${outcome}.`);
    dispatches.push({ iso: voteIso, motionId: m.id, kind: "ERGEBNIS", text: `Lagebericht: ${m.id} ${outcome === "ANGENOMMEN" ? "angenommen" : "abgelehnt"} (${ja} Ja / ${nein} Nein / ${enth} Enth.).` });
    await wait(third);
    clock += third;
  }

  const end = new Date(clock + 60000);
  await wait(60000);
  const passed = results.filter((x) => x.outcome === "ANGENOMMEN").length;
  say(end.toISOString(), PARL_CHAIR, "PROTOKOLL", `Sitzung ${agenda.sessionName} geschlossen. Angenommen: ${passed} von ${results.length}.`);
  dispatches.push({ iso: end.toISOString(), motionId: null, kind: "LAGE", text: `Lagebericht Abschluss: Sitzung geschlossen um ${berlinTime(end)}.` });

  const closing: ClosingProtocol = {
    sessionStart: berlinTime(start), sessionEnd: berlinTime(end), sessionName: agenda.sessionName, sessionNumber: cfg.sessionNumber,
    attendance, attendancePresent: present.map((m) => m.id),
    topicBullets: results.map((x) => {
      const title = motions.find((m) => m.id === x.motionId)?.title ?? x.motionId;
      return `${x.motionId} ${title} (${x.ja} Ja / ${x.nein} Nein / ${x.enth} Enth.)`;
    }),
    results, redeprotokoll,
  };
  return { agenda, dispatches, closing };
}

// Full German rendering of the three phases (plain text, no Markdown).
export function renderProtocol(s: HybridSession): string {
  const a = s.agenda;
  const c = s.closing;
  const L: string[] = [];
  L.push("PHASE 1 VORBEREITUNG");
  L.push(`Sitzungsname: ${a.sessionName}`, `Datum: ${a.dateLabel}`, `Beginn: ${a.startTime}`, `Geplante Dauer: ${a.scheduledMinutes} Minuten`);
  L.push(`Themen: ${a.topics.join("; ")}`, `Geplante Abstimmungen: ${a.scheduledVotes.join(", ")}`, `Eingeladene Delegierte: ${a.invitedDelegates} Sitze`);
  L.push("Zeitplan:");
  for (const t of a.timeline) L.push(`- ${berlinTime(new Date(t.startIso))} bis ${berlinTime(new Date(t.endIso))}: ${t.motionId !== "-" ? t.motionId + " " : ""}${t.title}${t.vote ? " (Abstimmung)" : ""}`);
  L.push("", "PHASE 2 LAUFENDE MELDUNGEN (Nachrichtendienst-Lageberichte)");
  for (const d of s.dispatches) L.push(`- ${berlinTime(new Date(d.iso))}: ${d.text}`);
  L.push("", "PHASE 3 SCHLUSSPROTOKOLL");
  L.push(`Sitzungsbeginn: ${c.sessionStart}`, `Sitzungsende: ${c.sessionEnd}`, `Sitzungsname: ${c.sessionName}`, `Sitzungsnummer: ${c.sessionNumber}`, `Anwesenheit: ${c.attendance}`);
  L.push("Behandelte Themen:", ...c.topicBullets.map((b) => `- ${b}`), "", "Redeprotokoll:");
  for (const l of c.redeprotokoll) L.push(`[${berlinTime(new Date(l.iso))}] ${l.speaker} (${l.kind}): ${l.text}`);
  return L.join("\n");
}
