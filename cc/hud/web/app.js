// ===== HUD (rendering and wiring only; all state changes go through the engine above) =====
const DISTRICTS = [
  { id: "governance", name: "Governance", col: 0, row: 0, desc: "chambers, archive", population: 120, capacity: 200, resources: 80, stability: 92 },
  { id: "hospital", name: "Hospital", col: 4, row: 0, desc: "wards, operating rooms", population: 340, capacity: 400, resources: 65, stability: 84 },
  { id: "open-sandbox", name: "Open Sandbox", col: 8, row: 0, desc: "open zone", population: 210, capacity: 300, resources: 58, stability: 77 },
  { id: "closed-sandbox", name: "Closed Sandbox", col: 12, row: 0, desc: "sealed zone, barrier", population: 60, capacity: 120, resources: 40, stability: 71 },
  { id: "factory", name: "Factory", col: 0, row: 4, desc: "assembly lines, warehouse", population: 180, capacity: 260, resources: 95, stability: 88 },
  { id: "pol", name: "POL", col: 4, row: 4, desc: "stealth shadow facility", population: 25, capacity: 40, resources: 70, stability: 60, hidden: true },
  { id: "military", name: "Military", col: 8, row: 4, desc: "barracks, command center", population: 290, capacity: 320, resources: 88, stability: 90 },
  { id: "unassigned", name: "UNASSIGNED", col: 12, row: 4, desc: "unassigned block", unassigned: true },
];

const mapEl = document.getElementById("map");
const telemetryEl = document.getElementById("telemetry");
const squadEl = document.getElementById("squad");
const tasksEl = document.getElementById("tasks");
const termEl = document.getElementById("terminal");
const filterEl = document.getElementById("filter");
const visasEl = document.getElementById("visas");
const gateEl = document.getElementById("gate");
const gateStateEl = document.getElementById("gate-state");
const tickInfoEl = document.getElementById("tick-info");
const autoBtn = document.getElementById("auto-btn");
const liveEl = document.getElementById("live");

let SIM = seedState(new Date().toISOString());
let autoTimer = null;
const AUTO_MS = 2000;

function nameOf(id) {
  if (id === "system") return "system";
  if (id === "governance") return "Governance (D1)";
  if (id === "military") return "Military (D7)";
  if (id === "all") return "all";
  return AGENTS[id] ? AGENTS[id].name : id;
}

const occupied = {};
DISTRICTS.forEach(function (d) { for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) occupied[(d.row + r) + "," + (d.col + c)] = d.id; });

function renderMap() {
  mapEl.innerHTML = "";
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 16; col++) {
      const id = occupied[row + "," + col];
      if (!id) { const c = document.createElement("div"); c.className = "cell"; mapEl.appendChild(c); continue; }
      const d = DISTRICTS.find(function (x) { return x.id === id; });
      if (d.col !== col || d.row !== row) continue;
      const div = document.createElement("div");
      div.style.gridColumn = (d.col + 1) + " / span 4";
      div.style.gridRow = (d.row + 1) + " / span 4";
      div.className = "district" + (d.hidden ? " pol" : "") + (d.unassigned ? " unassigned" : "");
      div.dataset.id = d.id;
      div.innerHTML = '<div class="label">' + d.name + '</div><div class="muted">' + d.desc + '</div>' + (d.unassigned ? "" : '<div class="base"></div>');
      if (!d.unassigned) div.onclick = function () { selectDistrict(d.id); };
      mapEl.appendChild(div);
    }
  }
}

function selectDistrict(id) {
  const d = DISTRICTS.find(function (x) { return x.id === id; });
  document.querySelectorAll(".district").forEach(function (el) { el.classList.toggle("selected", el.dataset.id === id); });
  telemetryEl.innerHTML =
    "<div class='label' style='color:#00E5FF'>" + d.name + "</div>" +
    "<div>population: " + d.population + " / " + d.capacity + "</div>" +
    "<div>resources: " + d.resources + "%</div>" +
    "<div>stability: " + d.stability + "%</div>";
}

function agentActivity(agentId) {
  const t = SIM.tasks.find(function (x) {
    return (x.status === "ASSIGNED" && x.developer === agentId) ||
           (x.status === "IN_REVIEW" && x.reviewer === agentId) ||
           (x.status === "ISSUE_OPEN" && x.fixer === agentId) ||
           (x.status === "FIXED" && x.reviewer === agentId);
  });
  if (!t) return { busy: false, text: "no task" };
  return { busy: true, text: t.id + " " + t.title + " (" + t.status + ")" };
}

function renderSquad() {
  squadEl.innerHTML = Object.keys(AGENTS).map(function (id) {
    const a = AGENTS[id];
    const act = agentActivity(id);
    const visa = SIM.visas.find(function (v) { return v.agent === id && v.status === "ACTIVE"; });
    const status = visa ? "OUTSIDE (" + visa.id + ")" : "ACTIVE";
    return "<div class='agent" + (act.busy ? "" : " idle") + "'>" +
      "<div class='id'>" + a.name + "</div>" +
      "<div class='role'>" + a.title + "</div>" +
      "<div class='doing'>" + act.text + "</div>" +
      "<div class='active'>status: " + status + "</div></div>";
  }).join("");
}

function renderTasks() {
  tasksEl.innerHTML = SIM.tasks.map(function (t) {
    const cls = t.status === "ISSUE_OPEN" ? " issue" : (t.status === "DONE" ? " done" : "");
    return "<div class='task" + cls + "'>" +
      "<div>" + t.id + " " + t.title + "</div>" +
      "<div class='muted'>" + t.status +
      (t.developer ? " | dev: " + nameOf(t.developer) : "") +
      (t.reviewer ? " | review: " + nameOf(t.reviewer) : "") +
      (t.fixer ? " | fix: " + nameOf(t.fixer) : "") +
      (t.qualityScore !== null ? " | quality: " + t.qualityScore : "") + "</div></div>";
  }).join("");
}

function renderGate() {
  const open = gateStatus(SIM.visas) === "OPEN";
  gateEl.className = "gate " + (open ? "open" : "secured");
  gateStateEl.textContent = open ? "OPEN" : "SECURED";
}

function fmtRemaining(ms) {
  if (ms <= 0) return "00:00";
  const s = Math.floor(ms / 1000);
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

function clearanceLabel(v) {
  if (v.status === "ACTIVE") return "GRANTED, CROSSED";
  if (v.status === "GRANTED") return "GRANTED, awaiting crossing";
  if (v.status === "GOV_CLEARED") return "Gov cleared, Military audit pending";
  if (v.status === "REQUESTED") return "Governance review pending";
  return v.status;
}

function renderVisas() {
  visasEl.innerHTML = SIM.visas.map(function (v) {
    const cls = v.status === "ACTIVE" ? "active" : (["EXPIRED", "RETURNED", "RECALLED", "DENIED"].indexOf(v.status) !== -1 ? "expired" : "");
    const timer = v.expiresAt ? "<span class='timer' data-exp='" + v.expiresAt + "'>--:--</span>" : "<span class='muted'>not crossed</span>";
    return "<div class='visa " + cls + "'>" +
      "<div>" + nameOf(v.agent) + " // " + v.type + "</div>" +
      "<div class='muted'>" + v.destination + "</div>" +
      "<div>clearance: " + clearanceLabel(v) + "</div>" +
      "<div>TTL remaining: " + timer + "</div></div>";
  }).join("") || "<div class='muted'>No visas on record.</div>";
}

function badgeFor(kind) {
  if (kind === "BUG" || kind === "RECALL" || kind === "EXPIRY") return "<span class='badge issue'>" + kind + "</span>";
  if (kind === "REVIEW" || kind === "FIX" || kind === "CLEARANCE") return "<span class='badge review'>" + kind + "</span>";
  return "<span class='badge info'>" + kind + "</span>";
}

function renderFilter() {
  const prev = filterEl.value;
  filterEl.innerHTML = "<option value=''>ALL AGENTS</option>" +
    Object.keys(AGENTS).map(function (id) { return "<option value='" + id + "'>" + AGENTS[id].name + "</option>"; }).join("");
  filterEl.value = prev;
}

function renderTerminal() {
  const f = filterEl.value;
  const rows = SIM.comms.filter(function (e) { return !f || e.from === f || e.to === f; });
  termEl.innerHTML = rows.map(function (e) {
    return "<div class='entry'><span class='ts'>" + e.ts + "</span> " + badgeFor(e.kind) +
      "<b>" + nameOf(e.from) + "</b> -> <b>" + nameOf(e.to) + "</b>" +
      (e.taskId ? " [" + e.taskId + "]" : "") + "<br/>" + e.message + "</div>";
  }).join("") || "<div class='muted'>No messages for this filter.</div>";
  termEl.scrollTop = termEl.scrollHeight;
}

function renderTickInfo() {
  tickInfoEl.textContent = "tick " + SIM.tick + " | " + new Date().toISOString().slice(11, 19) + " UTC";
}

function refreshTimers() {
  const now = Date.now();
  document.querySelectorAll(".visa .timer[data-exp]").forEach(function (el) {
    const ms = Date.parse(el.dataset.exp) - now;
    el.textContent = fmtRemaining(ms);
    el.closest(".visa").classList.toggle("expired", ms <= 0);
  });
}

function renderAll() {
  renderSquad();
  renderTasks();
  renderGate();
  renderVisas();
  renderFilter();
  renderTerminal();
  renderTickInfo();
  refreshTimers();
}

// One simulation step. Engine errors are logged to the comms feed instead of being swallowed.
function runTick() {
  try {
    SIM = simTick(SIM, new Date().toISOString(), DEFAULT_CONFIG, 200);
  } catch (e) {
    SIM = Object.assign({}, SIM, { comms: appendComms(SIM.comms, [{ id: "err-" + Date.now(), ts: new Date().toISOString(), from: "system", to: "all", kind: "BUG", taskId: null, message: "Tick error: " + e.message }], 200) });
  }
  renderAll();
}

// Advance the first visa one clearance step: REQUESTED -> GOV_CLEARED -> GRANTED -> ACTIVE.
function advanceVisa() {
  const now = new Date().toISOString();
  const v = SIM.visas.find(function (x) { return x.status === "REQUESTED" || x.status === "GOV_CLEARED" || x.status === "GRANTED"; });
  if (!v) { alert("No visa is waiting for a clearance step."); return; }
  try {
    let r;
    if (v.status === "REQUESTED") r = governanceApprove(SIM.visas, v.id, now);
    else if (v.status === "GOV_CLEARED") r = militaryAudit(SIM.visas, v.id, true, now);
    else r = crossBorder(SIM.visas, v.id, now);
    SIM = Object.assign({}, SIM, { visas: r.visas, comms: appendComms(SIM.comms, r.events, 200) });
  } catch (e) {
    alert("Visa step refused: " + e.message);
  }
  renderAll();
}

function setAuto(on) {
  if (on && !autoTimer) autoTimer = setInterval(runTick, AUTO_MS);
  if (!on && autoTimer) { clearInterval(autoTimer); autoTimer = null; }
  autoBtn.textContent = "AUTO: " + (on ? "ON" : "OFF");
  autoBtn.classList.toggle("on", on);
  liveEl.textContent = on ? "LIVE" : "PAUSED";
}

filterEl.onchange = renderTerminal;
document.getElementById("tick-btn").onclick = runTick;
document.getElementById("visa-btn").onclick = advanceVisa;
autoBtn.onclick = function () { setAuto(!autoTimer); };
document.getElementById("sim-reset").onclick = function () {
  SIM = seedState(new Date().toISOString());
  renderAll();
};

let scale = 1;
function applyTransform(iso) {
  mapEl.style.transform = (iso ? "rotateX(55deg) rotateZ(-45deg) " : "") + "scale(" + scale + ")";
}
document.getElementById("view-top").onclick = function () { applyTransform(false); };
document.getElementById("view-iso").onclick = function () { applyTransform(true); };
document.getElementById("zoom-in").onclick = function () { scale = Math.min(2, scale + 0.1); applyTransform(false); };
document.getElementById("zoom-out").onclick = function () { scale = Math.max(0.5, scale - 0.1); applyTransform(false); };
document.getElementById("reset").onclick = function () { scale = 1; applyTransform(false); };

// ===== LIVE SNAPSHOT (hud/live.json, written by the heartbeat) =====
// Shows real backend numbers. If the file is missing or invalid, the panel says so and does not show stale values.
function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]; }); }
function renderLive(snap) {
  const kv = document.getElementById("live-kv");
  const kvs = [
    ["TICK", snap.tick],
    ["KKH PATIENTS", snap.kkh.inHospital],
    ["D4 LEDGER", snap.d4Ledger.integrity ? "BALANCED" : "IMBALANCED"],
    ["MINT DYNAMICS", snap.d4Ledger.mintDynamicsWorkers + " workers"],
    ["MINT BALANCE", snap.d4Ledger.mintDynamicsBalance.toFixed(2) + " CCC"],
    ["D9 OPEN JOBS", snap.workforce.summary.open],
    ["D9 EMPLOYED", snap.workforce.summary.employed],
    ["D9 TRAINING", snap.workforce.summary.training],
  ];
  kv.innerHTML = kvs.map(function (p) { return '<div class="live-kv"><div class="k">' + esc(p[0]) + '</div><div class="v">' + esc(p[1]) + '</div></div>'; }).join("");
  document.getElementById("live-board").innerHTML = snap.workforce.board.length
    ? snap.workforce.board.map(function (j) { return '<div class="pop-row"><span class="k">' + esc(j.employer) + '</span><span>' + esc(j.requiredTier) + ' ' + esc(j.salary) + ' CCC x' + esc(j.openings) + '</span></div>'; }).join("")
    : '<div class="muted">no open listings</div>';
  document.getElementById("live-districts").innerHTML = snap.districts.map(function (d) {
    return '<div class="pop-row"><span class="k">' + esc(d.district) + '</span><span>' + esc(d.citizens) + ' citizens' + (d.burnoutAlerts ? ' | <span class="st">' + esc(d.burnoutAlerts) + ' KKH alert</span>' : '') + '</span></div>';
  }).join("");
  renderRoster(snap.citizens || []);
  document.getElementById("live-status").textContent = "snapshot " + snap.generatedAt;
}
function renderRoster(list) {
  const el = document.getElementById("live-roster");
  if (!list.length) { el.innerHTML = '<div class="muted">no roster in snapshot</div>'; return; }
  const rows = list.map(function (c) {
    return "<tr><td>" + esc(c.name) + "</td><td>" + esc(c.id) + "</td><td>" + esc(c.tier) + "</td><td class=\"perm\">" + esc(c.zulassung) + "</td><td>" + esc(c.team || "-") + "</td><td>" + esc(c.status) + "</td></tr>";
  }).join("");
  el.innerHTML = "<table class=\"roster-table\"><thead><tr><th>NAME</th><th>ID</th><th>TIER</th><th>ZULASSUNG</th><th>TEAM</th><th>STATUS</th></tr></thead><tbody>" + rows + "</tbody></table>";
}
function loadLive() {
  fetch("hud/live.json", { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(function (snap) {
      if (typeof snap.tick !== "number" || !snap.d4Ledger || !snap.workforce) throw new Error("snapshot shape invalid");
      renderLive(snap);
    })
    .catch(function (e) {
      document.getElementById("live-status").innerHTML = '<div class="live-err">LIVE DATA UNAVAILABLE: ' + esc(e.message) + '</div>';
    });
}
loadLive();
setInterval(loadLive, 60000);

renderMap();
renderAll();
setAuto(true);
setInterval(refreshTimers, 1000);
// ===== PARLIAMENT HUD =====
let PARL = parlSeed(new Date().toISOString());
let parlView = "transcript";
const parlBodyEl = document.getElementById("parl-body");
const parlStatutesEl = document.getElementById("parl-statutes");
function renderParl() {
  document.getElementById("parl-session").textContent = PARL.id + " " + PARL.title;
  document.getElementById("parl-state").textContent = PARL.state;
  const t = parlTally(PARL);
  document.getElementById("parl-yes").textContent = t.YES;
  document.getElementById("parl-no").textContent = t.NO;
  document.getElementById("parl-abs").textContent = t.ABSTAIN;
  document.getElementById("parl-cast").textContent = t.cast;
  document.getElementById("parl-view").textContent = "VIEW: " + (parlView === "transcript" ? "TRANSCRIPT" : "PROTOCOL");
  const rows = parlView === "transcript" ? PARL.transcript : PARL.transcript.filter(function (e) { return ["PROTOCOL", "VOTE_RESULT", "RATIFY", "VOTE_CALL", "MOTION"].indexOf(e.kind) !== -1; });
  parlBodyEl.innerHTML = rows.map(function (e) {
    return "<div class='entry'><span class='ts'>#" + e.seq + " " + e.ts.slice(11, 19) + "</span> <span class='badge info'>" + e.kind + "</span><b>" + nameOf(e.speaker) + "</b><br/>" + e.text + "</div>";
  }).join("") || "<div class='muted'>No entries.</div>";
  parlBodyEl.scrollTop = parlBodyEl.scrollHeight;
  parlStatutesEl.innerHTML = PARL.statutes.map(function (s) {
    return "<div class='statute'><b>" + s.no + "</b> " + s.title + " (" + s.motionId + ")<br/><span class='muted'>YES " + s.yes + " / NO " + s.no_ + " / ABSTAIN " + s.abstain + " | recorded by " + nameOf(s.recordedBy) + "</span></div>";
  }).join("") || "<div class='muted'>No statutes ratified yet.</div>";
}
function parlNext() {
  if (PARL.state === "RATIFIED") { alert("Session is ratified. Reset to start a new session."); return; }
  try { PARL = parlStep(PARL, new Date().toISOString()); }
  catch (e) { alert("Parliament step refused: " + e.message); }
  renderParl();
}
document.getElementById("parl-step").onclick = parlNext;
document.getElementById("parl-reset").onclick = function () { PARL = parlSeed(new Date().toISOString()); renderParl(); };
document.getElementById("parl-view").onclick = function () { parlView = parlView === "transcript" ? "protocol" : "transcript"; renderParl(); };
renderParl();
// ===== POPULATION HUD (state lives here; logic comes from the engine above) =====
const POP = { citizens: buildCitizenRoster(200), teachers: buildTeacherRoster(60), apex: buildApexCompany(APEX_AGENT_COUNT), session: null };
POP.exam = runTeacherExams(POP.teachers, POP.apex);
POP.mentors = mentorRetakeGroup(
  POP.exam.results.filter(function (r) { return !r.certified; }).map(function (r) { return r.teacherId; }),
  POP.exam.results.filter(function (r) { return r.certified; }).map(function (r) { return r.teacherId; })
);
const citFilterEl = document.getElementById("cit-filter");
CITIZEN_STATUSES.forEach(function (s) { citFilterEl.add(new Option(s, s)); });
function row(cls, key, text, st) {
  return "<div class='pop-row " + cls + "'><span class='k'>" + key + "</span><span>" + text + "</span><span class='st'>" + st + "</span></div>";
}
function renderCitizens() {
  const f = citFilterEl.value;
  const rows = POP.citizens.filter(function (c) { return !f || c.status === f; });
  document.getElementById("cit-count").textContent = rows.length + " shown";
  document.getElementById("cit-list").innerHTML = rows.map(function (c) {
    const cls = c.status === "IN_TRAINING" ? "train" : c.status === "IN_KKH" ? "kkh" : "";
    return row(cls, c.id, c.name + " | " + c.location.district + " | " + c.company, c.status);
  }).join("") || "<div class='muted'>No citizens.</div>";
}
function renderTeachers() {
  const cert = POP.exam.results.filter(function (r) { return r.certified; }).length;
  document.getElementById("tea-sum").textContent = "certified " + cert + " | failed " + (POP.exam.total - cert) + " | mentor groups " + POP.mentors.length;
  const mentorOf = {};
  POP.mentors.forEach(function (g) { g.menteeIds.forEach(function (id) { mentorOf[id] = g.mentorId; }); });
  document.getElementById("tea-list").innerHTML = POP.exam.results.map(function (r) {
    const t = POP.teachers.find(function (x) { return x.id === r.teacherId; });
    const st = r.certified ? "CERTIFIED" : "FAILED, mentor " + mentorOf[r.teacherId];
    return row(r.certified ? "cert" : "fail", r.teacherId, t.subject, st);
  }).join("");
}
function renderApex() {
  document.getElementById("apx-list").innerHTML = POP.apex.map(function (a) { return row("", a.id, a.name + " | " + a.tasks[0], "24/7"); }).join("");
}
function renderCampus() {
  const st = campusStatus(POP.session);
  document.getElementById("campus-state").textContent = st.active ? "ACTIVE until " + st.untilTimestamp.slice(0, 16).replace("T", " ") + " UTC" : "no session";
  const body = document.getElementById("campus-body");
  if (!st.active) { body.innerHTML = "<div class='muted'>No active learning session.</div>"; return; }
  const subj = Object.keys(st.subjects).map(function (k) { return row("train", k, "", st.subjects[k] + " learners"); }).join("");
  body.innerHTML = "<div class='pop-sum'>learners " + st.learners + " | batches " + st.batches + " | teachers " + st.teachers + " | classrooms at D3</div>" + subj;
}
function renderPop() { renderCitizens(); renderTeachers(); renderApex(); renderCampus(); }
citFilterEl.onchange = renderCitizens;
document.getElementById("campus-start").onclick = function () {
  try {
    const r = startCampusLearningSession(POP.citizens, addSeconds(new Date().toISOString(), 24 * 3600));
    POP.citizens = r.roster;
    POP.session = r.session;
  } catch (e) { alert("Campus session refused: " + e.message); }
  renderPop();
};
renderPop();
