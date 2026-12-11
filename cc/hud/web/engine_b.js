const PARL_FACTIONS = ["Industry", "Security", "Tech", "Citizens", "Health", "Recon"];
const PARL_FACTION_DISTRICT = { Industry: "factory", Security: "military", Tech: "pol", Citizens: "open-sandbox", Health: "hospital", Recon: "exit-gate" };
const PARL_FACTION_JURISDICTION = {
  Industry: "production, supply chains and factory output",
  Security: "border gate, visas and military audit",
  Tech: "build pipeline, APIs and system integrity",
  Citizens: "civic rights, districts and population welfare",
  Health: "medical response, crash recovery and resources",
  Recon: "external reconnaissance and API bridges",
};
const PARLIAMENT_ROSTER = (function () {
  const out = [];
  PARL_FACTIONS.forEach(function (f) {
    for (let j = 1; j <= 5; j++) out.push({ id: "dl-" + f.toLowerCase() + "-" + j, name: f + " Delegate " + j, kind: "DELEGATE", rank: "Abgeordneter", faction: f, district: PARL_FACTION_DISTRICT[f], jurisdiction: PARL_FACTION_JURISDICTION[f] });
  });
  for (let i = 1; i <= 5; i++) out.push({ id: "gf-0" + i, name: "Discussion Leader " + i, kind: "LEADER", rank: "Gesprächsführer", faction: null, district: "governance", jurisdiction: "agenda, debate order and vote calls" });
  for (let i = 1; i <= 3; i++) out.push({ id: "sf-0" + i, name: "Protocol Keeper " + i, kind: "SCRIBE", rank: "Schriftführer", faction: null, district: "governance", jurisdiction: "transcript, vote record and statute registry" });
  return out;
})();
const PARL_CHAIR = "gf-01";
const PARL_SCRIBES = ["sf-01", "sf-02", "sf-03"];
const PARL_TRANSITIONS = { INTRODUCTIONS: ["PROPOSAL"], PROPOSAL: ["DEBATE"], DEBATE: ["VOTING"], VOTING: ["RATIFIED"], RATIFIED: [] };
const PARL_DEMO_MOTIONS = [
  { id: "M-001", title: "Standing orders of the Assembly", text: "Adopt speaking order, debate limits and the vote procedure for the Assembly.", proposer: "gf-02" },
  { id: "M-002", title: "Double clearance for WWW exits", text: "Every WWW exit visa needs Governance and Military clearance before the gate opens.", proposer: "gf-03" },
  { id: "M-003", title: "Health priority for recovery", text: "Health delegates get priority on crash and memory-leak recovery plans in District 2.", proposer: "gf-04" },
];
function parlMember(id) { const m = PARLIAMENT_ROSTER.find(function (x) { return x.id === id; }); if (!m) throw new Error("unknown member " + id); return m; }
function parlCanTransition(from, to) { return PARL_TRANSITIONS[from].indexOf(to) !== -1; }
function parlGoTo(s, to) { if (!parlCanTransition(s.state, to)) throw new Error("illegal session " + s.state + " -> " + to); return Object.assign({}, s, { state: to }); }
function parlSay(s, speaker, kind, text, ts) {
  return Object.assign({}, s, { transcript: s.transcript.concat([{ seq: s.transcript.length + 1, ts: ts, speaker: speaker, kind: kind, text: text }]) });
}
function parlScribe(s) { return PARL_SCRIBES[s.statutes.length % PARL_SCRIBES.length]; }
function parlCreateSession(number, title, statutes) {
  return { id: "S" + String(number).padStart(2, "0"), number: number, title: title, state: "INTRODUCTIONS", chair: PARL_CHAIR, motion: null, votes: {}, outcome: null, transcript: [], statutes: statutes || [] };
}
function parlRunIntroductions(s, ts) {
  let cur = parlGoTo(s, "PROPOSAL");
  cur = parlSay(cur, PARL_CHAIR, "PROTOCOL", "Session " + s.id + " opened: " + s.title + ". Chair: " + PARL_CHAIR + ". Protocol keepers: " + PARL_SCRIBES.join(", ") + ".", ts);
  PARLIAMENT_ROSTER.forEach(function (m) {
    const text = m.kind === "DELEGATE" ? "Faction " + m.faction + ", " + m.district + " district. Jurisdiction: " + m.jurisdiction + "."
      : m.kind === "LEADER" ? "Discussion Leader. I set the agenda, the debate order and call votes."
      : "Protocol Keeper. I transcribe proceedings, record votes and cement ratified statutes.";
    cur = parlSay(cur, m.id, "INTRO", text, ts);
  });
  return parlSay(cur, PARL_SCRIBES[0], "PROTOCOL", "Procedure set: motion, debate, vote, ratification. Votes are YES, NO or ABSTAIN. Only delegates vote. A motion passes when YES exceeds NO.", ts);
}
function parlTableMotion(s, motion, ts) {
  if (s.state !== "PROPOSAL") throw new Error("motions are tabled in PROPOSAL, state is " + s.state);
  const p = parlMember(motion.proposer);
  if (p.kind === "SCRIBE") throw new Error("protocol keepers cannot propose motions");
  if (!motion.id || !motion.title) throw new Error("motion needs an id and a title");
  const cur = parlGoTo(Object.assign({}, s, { motion: motion }), "DEBATE");
  return parlSay(cur, motion.proposer, "MOTION", "Motion " + motion.id + ": " + motion.title + ". " + motion.text, ts);
}
function parlSpeak(s, speakerId, text, ts) {
  if (s.state !== "DEBATE") throw new Error("speeches happen in DEBATE, state is " + s.state);
  parlMember(speakerId);
  if (!text.trim()) throw new Error("empty speech");
  return parlSay(s, speakerId, "SPEECH", text, ts);
}
function parlCallVote(s, ts) {
  if (!s.motion) throw new Error("no motion on the floor");
  const cur = parlGoTo(s, "VOTING");
  return parlSay(cur, s.chair, "VOTE_CALL", "Vote called on motion " + s.motion.id + ". Delegates vote YES, NO or ABSTAIN.", ts);
}
function parlCastVote(s, delegateId, choice) {
  if (s.state !== "VOTING") throw new Error("votes are cast in VOTING, state is " + s.state);
  const m = parlMember(delegateId);
  if (m.kind !== "DELEGATE") throw new Error(m.name + " is not a delegate and cannot vote");
  if (["YES", "NO", "ABSTAIN"].indexOf(choice) === -1) throw new Error("invalid choice " + choice);
  if (s.votes[delegateId]) throw new Error(delegateId + " has already voted");
  const votes = Object.assign({}, s.votes); votes[delegateId] = choice;
  return Object.assign({}, s, { votes: votes });
}
function parlTally(s) {
  const t = { YES: 0, NO: 0, ABSTAIN: 0, cast: 0, eligible: PARLIAMENT_ROSTER.filter(function (m) { return m.kind === "DELEGATE"; }).length };
  Object.keys(s.votes).forEach(function (id) { t[s.votes[id]] += 1; t.cast += 1; });
  return t;
}
function parlCloseVote(s, ts) {
  if (s.state !== "VOTING" || !s.motion) throw new Error("no open vote to close");
  const t = parlTally(s);
  if (t.cast < t.eligible) throw new Error("vote incomplete: " + t.cast + " of " + t.eligible + " delegates have voted");
  const passed = t.YES > t.NO;
  const scribe = parlScribe(s);
  const motion = s.motion;
  let cur = parlSay(Object.assign({}, s, { outcome: passed ? "PASSED" : "FAILED" }), scribe, "VOTE_RESULT",
    "Result on " + motion.id + ": YES " + t.YES + ", NO " + t.NO + ", ABSTAIN " + t.ABSTAIN + ". " + (passed ? "PASSED" : "FAILED") + ".", ts);
  let statutes = s.statutes;
  if (passed) {
    const statute = { no: "GBl. " + String(statutes.length + 1).padStart(3, "0"), sessionId: s.id, motionId: motion.id, title: motion.title, text: motion.text, yes: t.YES, no_: t.NO, abstain: t.ABSTAIN, ratifiedAt: ts, recordedBy: scribe };
    statutes = statutes.concat([statute]);
    cur = parlSay(cur, scribe, "RATIFY", "Statute " + statute.no + " ratified: " + motion.title + ".", ts);
  }
  return parlGoTo(Object.assign({}, cur, { statutes: statutes }), "RATIFIED");
}
function parlDemoChoice(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 97;
  return h % 5 === 0 ? "ABSTAIN" : h % 2 === 0 ? "YES" : "NO";
}
function parlStep(s, ts) {
  if (s.state === "INTRODUCTIONS") return parlRunIntroductions(s, ts);
  if (s.state === "PROPOSAL") return parlTableMotion(s, PARL_DEMO_MOTIONS[s.number % PARL_DEMO_MOTIONS.length], ts);
  if (s.state === "DEBATE") {
    const speeches = s.transcript.filter(function (e) { return e.kind === "SPEECH"; }).length;
    if (speeches < 6) {
      const speaker = PARLIAMENT_ROSTER.filter(function (m) { return m.kind === "DELEGATE"; })[speeches * 5];
      return parlSpeak(s, speaker.id, "On " + s.motion.id + ": " + speaker.faction + " supports this motion if " + speaker.jurisdiction + " stays protected.", ts);
    }
    return parlCallVote(s, ts);
  }
  if (s.state === "VOTING") {
    let cur = s;
    PARLIAMENT_ROSTER.forEach(function (m) { if (m.kind === "DELEGATE" && !cur.votes[m.id]) cur = parlCastVote(cur, m.id, parlDemoChoice(m.id)); });
    return parlCloseVote(cur, ts);
  }
  return s;
}
function parlSeed(ts) { return parlRunIntroductions(parlCreateSession(0, "Konstituierende Sitzung", []), ts); }
// ---- Population engine (port of supervisor.ts: citizens, teachers, APEX, campus, KKH, exams). ----
const CIT_FIRST = ["Ada","Bram","Cora","Dex","Eli","Fenna","Gio","Hana","Ivo","Jade","Kai","Lena","Milo","Nia","Oren","Pia","Quin","Rhea","Sol","Tara"];
const CIT_LAST = ["Vale","Stroem","Kessel","Oduya","Marr","Lindqvist","Rahn","Tavares","Okafor","Brandt"];
const CITIZEN_COMPANIES = ["Forge Dynamics","Aegis Border","Synapse Health","Vector Recon","Nexus Academy","Mint Dynamics","Parliamentary Staff"];
const CITIZEN_DISTRICTS = ["D1","D2","D3","D4","D5","D6","D7"];
const CITIZEN_TIERS = ["Tier 0","Tier 1","Tier 2","Tier 3","Tier 4"];
const CITIZEN_SHIFTS = ["Shift A","Shift B","Shift C"];
const CITIZEN_STATUSES = ["ON_DUTY","OFF_DUTY_EXPLORING","IN_TRAINING","RESTING","IN_KKH"];
const DISTRICT_CENTER = { D1:{x:1.5,y:1.5}, D2:{x:5.5,y:1.5}, D3:{x:9.5,y:1.5}, D4:{x:13.5,y:1.5}, D5:{x:1.5,y:5.5}, D6:{x:5.5,y:5.5}, D7:{x:9.5,y:5.5} };
const TEACHER_SUBJECTS = ["Code Architecture","Prompt Engineering","Systems Health","Security Protocols","Recon","Ethics & Governance"];
const TEACHER_CAMPUS = "D3 Nexus Campus", CAMPUS_LOCATION_LABEL = "D3 Nexus Campus", CAMPUS_BATCH_SIZE = 10;
const APEX_COMPANY_ID = "APEX-00", APEX_DISTRICT = "D1", APEX_LOCATION_LABEL = "D1 Governance, Core Apex Vault", APEX_AGENT_COUNT = 15;
const APEX_TASKS = ["Direct orders","Supreme audits","Simulation balance","City-wide certifications"];
const EXAM_MODULES = ["Fachkompetenz","Stadt-Kodex","Ethik/Support"], EXAM_PASS_SCORE = 70, REEXAM_MAX_ATTEMPTS = 50;
const KKH_DISTRICT = "D2", KKH_LOCATION_LABEL = "D2 KKH";
function stableHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
function pad3(n) { return String(n).padStart(3, "0"); }
function cityName(i) { return CIT_FIRST[i % CIT_FIRST.length] + " " + CIT_LAST[Math.floor(i / CIT_FIRST.length) % CIT_LAST.length]; }
function buildCitizenRoster(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const n = i + 1, district = CITIZEN_DISTRICTS[i % 7], c = DISTRICT_CENTER[district];
    out.push({ id: "CIT-" + pad3(n), name: cityName(i) + " " + pad3(n), company: CITIZEN_COMPANIES[i % 7], district: district,
      tier: CITIZEN_TIERS[Math.floor(i / 40) % 5], shift: CITIZEN_SHIFTS[i % 3], status: CITIZEN_STATUSES[i % 4],
      location: { district: district, x: c.x, y: c.y, label: district + " sector " + ((i % 4) + 1) }, home: district,
      burnout: stableHash("CIT-" + pad3(n)) % 100, training: null });
  }
  return out;
}
function buildTeacherRoster(count) {
  const out = [], c = DISTRICT_CENTER.D3;
  for (let i = 0; i < count; i++) {
    const n = i + 1;
    out.push({ id: "TEA-" + pad3(n), kind: "TEACHER", name: "Lehrer " + cityName(i) + " " + pad3(n), company: "Nexus Academy", district: "D3",
      tier: i % 2 === 0 ? "Tier 2" : "Tier 3", shift: CITIZEN_SHIFTS[i % 3], status: "ON_DUTY",
      subject: TEACHER_SUBJECTS[i % TEACHER_SUBJECTS.length], campus: TEACHER_CAMPUS,
      location: { district: "D3", x: c.x, y: c.y, label: TEACHER_CAMPUS + " classroom " + ((i % 6) + 1) }, home: "D3",
      burnout: stableHash("TEA-" + pad3(n)) % 100 });
  }
  return out;
}
function buildApexCompany(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const n = i + 1;
    out.push({ id: "APX-" + pad3(n), name: "Apex Agent " + pad3(n), company: APEX_COMPANY_ID, reportsTo: APEX_COMPANY_ID,
      district: APEX_DISTRICT, location: APEX_LOCATION_LABEL, schedule: "24/7", tasks: [APEX_TASKS[i % APEX_TASKS.length]] });
  }
  return out;
}
function examScore(teacherId, module) { return 50 + (stableHash(teacherId + "|" + module) % 51); }
function examinerFor(index, moduleIdx, examiners) { return examiners[(index + moduleIdx) % examiners.length].id; }
function runTeacherExams(teachers, examiners) {
  const results = teachers.map(function (t, i) {
    const modules = EXAM_MODULES.map(function (m, mi) {
      const score = examScore(t.id, m);
      return { module: m, score: score, passed: score >= EXAM_PASS_SCORE, examiner: examinerFor(i, mi, examiners) };
    });
    return { teacherId: t.id, subject: t.subject, modules: modules, certified: modules.every(function (x) { return x.passed; }) };
  });
  const certified = results.filter(function (r) { return r.certified; }).length;
  return { total: results.length, certified: certified, failed: results.length - certified, results: results };
}
function mentorRetakeGroup(failedIds, certifiedIds) {
  if (!certifiedIds.length) throw new Error("no certified mentors available");
  const groups = certifiedIds.map(function (id) { return { mentorId: id, menteeIds: [] }; });
  failedIds.forEach(function (id, i) { groups[i % groups.length].menteeIds.push(id); });
  return groups;
}
function startCampusLearningSession(roster, untilTimestamp) {
  if (!isFinite(Date.parse(untilTimestamp))) throw new Error("untilTimestamp must be an ISO timestamp");
  const exam = runTeacherExams(buildTeacherRoster(60), buildApexCompany(APEX_AGENT_COUNT));
  const certifiedIds = exam.results.filter(function (r) { return r.certified; }).map(function (r) { return r.teacherId; });
  const teachers = buildTeacherRoster(60).filter(function (t) { return certifiedIds.indexOf(t.id) !== -1; });
  if (!teachers.length) throw new Error("no certified teachers available for campus training");
  const learners = roster.filter(function (c) { return c.status !== "IN_KKH"; });
  const assignments = learners.map(function (c, i) {
    const batch = Math.floor(i / CAMPUS_BATCH_SIZE), teacher = teachers[batch % teachers.length];
    return { citizenId: c.id, teacherId: teacher.id, subject: teacher.subject, classroom: CAMPUS_LOCATION_LABEL + " classroom " + ((batch % 6) + 1), batch: batch };
  });
  const byId = {};
  assignments.forEach(function (a) { byId[a.citizenId] = a; });
  const c0 = DISTRICT_CENTER.D3;
  const updated = roster.map(function (c) {
    const a = byId[c.id];
    if (!a) return c;
    return Object.assign({}, c, { status: "IN_TRAINING", district: "D3",
      location: { district: "D3", x: c0.x, y: c0.y, label: a.classroom },
      training: { teacherId: a.teacherId, subject: a.subject, classroom: a.classroom, batch: a.batch, untilTimestamp: untilTimestamp } });
  });
  return { roster: updated, session: { untilTimestamp: untilTimestamp, assignments: assignments } };
}
function campusStatus(session) {
  if (!session) return { active: false, learners: 0, batches: 0, teachers: 0, subjects: {} };
  const subjects = {}, batches = {}, teachers = {};
  session.assignments.forEach(function (a) { subjects[a.subject] = (subjects[a.subject] || 0) + 1; batches[a.batch] = true; teachers[a.teacherId] = true; });
  return { active: true, untilTimestamp: session.untilTimestamp, learners: session.assignments.length,
    batches: Object.keys(batches).length, teachers: Object.keys(teachers).length, subjects: subjects };
}

// ===== ENGINE END =====
