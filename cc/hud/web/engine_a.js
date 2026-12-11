// ===== ENGINE BEGIN (vanilla JS port of supervisor.ts; keep in sync, tests.ts checks parity) =====
const AGENTS = {
  "vance-01": { name: "Vance-01", role: "LEAD", title: "Lead Architect / Supervisor" },
  "kora-02": { name: "Kora-02", role: "VISITOR", title: "Visitor / Code Reviewer" },
  "cipher-03": { name: "Cipher-03", role: "PROBLEMER", title: "Problemer / Bugfixer" },
  "torin-04": { name: "Torin-04", role: "DEV", title: "Dev 1 / Feature Builder" },
  "nyx-05": { name: "Nyx-05", role: "DEV", title: "Dev 2 / Feature Builder" },
};
const LEAD = "vance-01", VISITOR = "kora-02", PROBLEMER = "cipher-03";
const DEVS = ["torin-04", "nyx-05"];
const GOVERNANCE_DISTRICT = "governance", MILITARY_DISTRICT = "military";
const WORK_TICKS = 2;
const TASK_TRANSITIONS = {
  QUEUED: ["ASSIGNED"], ASSIGNED: ["IN_REVIEW"], IN_REVIEW: ["DONE", "ISSUE_OPEN"],
  ISSUE_OPEN: ["FIXED"], FIXED: ["IN_REVIEW"], DONE: ["ISSUE_OPEN"],
};
const VISA_TRANSITIONS = {
  REQUESTED: ["GOV_CLEARED", "DENIED"], GOV_CLEARED: ["GRANTED", "DENIED"], GRANTED: ["ACTIVE"],
  ACTIVE: ["RETURNED", "RECALLED", "EXPIRED"], RETURNED: [], RECALLED: [], EXPIRED: [], DENIED: [],
};
const DEFAULT_CONFIG = {
  autoActivate: true,
  activeAgents: ["vance-01", "kora-02", "cipher-03", "torin-04", "nyx-05"],
  minQualityScore: 70,
};

function canTransition(from, to) { return TASK_TRANSITIONS[from].indexOf(to) !== -1; }
function canVisaTransition(from, to) { return VISA_TRANSITIONS[from].indexOf(to) !== -1; }
function agentName(id) { return AGENTS[id] ? AGENTS[id].name : id; }
function addSeconds(iso, s) { return new Date(Date.parse(iso) + s * 1000).toISOString(); }
function remainingSeconds(v, nowIso) {
  if (v.expiresAt === null) return null;
  return Math.max(0, Math.floor((Date.parse(v.expiresAt) - Date.parse(nowIso)) / 1000));
}

function isReady(task, tasks) {
  if (task.status !== "QUEUED") return false;
  return task.dependsOn.every(function (d) {
    const dep = tasks.find(function (t) { return t.id === d; });
    return dep !== undefined && dep.status === "DONE";
  });
}

function busyAgents(tasks) {
  const busy = new Set();
  tasks.forEach(function (t) {
    if (t.status === "ASSIGNED" && t.developer) busy.add(t.developer);
    if (t.status === "IN_REVIEW" && t.reviewer) busy.add(t.reviewer);
    if (t.status === "ISSUE_OPEN" && t.fixer) busy.add(t.fixer);
  });
  return busy;
}

function superviseOnce(tasks, cfg) {
  cfg = cfg || DEFAULT_CONFIG;
  const out = [];
  const active = new Set(cfg.activeAgents);
  tasks.forEach(function (t) {
    if (t.status === "DONE" && t.qualityScore !== null && t.qualityScore < cfg.minQualityScore) {
      out.push({ kind: "REOPEN", taskId: t.id, agent: PROBLEMER, reason: "quality " + t.qualityScore + " below " + cfg.minQualityScore });
    }
  });
  if (!cfg.autoActivate) {
    const ready = tasks.filter(function (t) { return isReady(t, tasks); });
    if (ready.length) out.push({ kind: "HOLD", reason: ready.length + " task(s) ready; autoActivate off" });
    return out;
  }
  const busy = busyAgents(tasks);
  const free = function (a) { return active.has(a) && !busy.has(a); };
  tasks.forEach(function (t) {
    if (t.status === "ISSUE_OPEN" && !t.fixer && free(PROBLEMER)) {
      out.push({ kind: "ASSIGN_FIX", taskId: t.id, agent: PROBLEMER, reason: "open issue" });
      busy.add(PROBLEMER);
    }
  });
  tasks.forEach(function (t) {
    if ((t.status === "IN_REVIEW" || t.status === "FIXED") && !t.reviewer && free(VISITOR)) {
      out.push({ kind: "REVIEW", taskId: t.id, agent: VISITOR, reason: t.status === "FIXED" ? "fix ready for re-inspection" : "awaiting inspection" });
      busy.add(VISITOR);
    }
  });
  const readyList = tasks.filter(function (t) { return isReady(t, tasks); });
  for (let i = 0; i < readyList.length; i++) {
    const dev = DEVS.find(function (d) { return free(d); });
    if (!dev) break;
    out.push({ kind: "ASSIGN", taskId: readyList[i].id, agent: dev, reason: "ready and developer free" });
    busy.add(dev);
  }
  const idle = Array.from(active).filter(function (a) { return a !== LEAD && free(a) && !out.some(function (d) { return d.agent === a; }); });
  if (idle.length) out.push({ kind: "IDLE_REPORT", reason: "idle with no work: " + idle.join(", ") });
  return out;
}

function applyDecision(tasks, d) {
  return tasks.map(function (t) {
    if (t.id !== d.taskId) return t;
    if (d.kind === "ASSIGN") {
      if (!canTransition(t.status, "ASSIGNED")) throw new Error("illegal " + t.status + " -> ASSIGNED");
      return Object.assign({}, t, { status: "ASSIGNED", developer: d.agent, progress: 0 });
    }
    if (d.kind === "REVIEW") {
      const attach = t.status === "IN_REVIEW" && !t.reviewer;
      if (!attach && !canTransition(t.status, "IN_REVIEW")) throw new Error("illegal " + t.status + " -> IN_REVIEW");
      return Object.assign({}, t, { status: "IN_REVIEW", reviewer: d.agent, progress: 0 });
    }
    if (d.kind === "ASSIGN_FIX") {
      if (t.status !== "ISSUE_OPEN") throw new Error("fix needs ISSUE_OPEN, got " + t.status);
      return Object.assign({}, t, { fixer: d.agent, progress: 0 });
    }
    if (d.kind === "REOPEN") {
      if (!canTransition(t.status, "ISSUE_OPEN")) throw new Error("illegal " + t.status + " -> ISSUE_OPEN");
      return Object.assign({}, t, { status: "ISSUE_OPEN", fixer: null, reviewer: null, progress: 0 });
    }
    return t;
  });
}

function decisionsToComms(decisions, ts, idPrefix) {
  return decisions.map(function (d, i) {
    const id = idPrefix + "-" + i;
    const name = function (a) { return a && AGENTS[a] ? AGENTS[a].name : "system"; };
    if (d.kind === "ASSIGN") return { id: id, ts: ts, from: LEAD, to: d.agent, kind: "ASSIGN", taskId: d.taskId, message: "Task " + d.taskId + " assigned to " + name(d.agent) + " (" + d.reason + ")" };
    if (d.kind === "REVIEW") return { id: id, ts: ts, from: LEAD, to: d.agent, kind: "HANDOFF", taskId: d.taskId, message: "Task " + d.taskId + " sent to " + name(d.agent) + " for review (" + d.reason + ")" };
    if (d.kind === "ASSIGN_FIX") return { id: id, ts: ts, from: LEAD, to: d.agent, kind: "BUG", taskId: d.taskId, message: "Issue on " + d.taskId + " sent to " + name(d.agent) + " to fix" };
    if (d.kind === "REOPEN") return { id: id, ts: ts, from: LEAD, to: d.agent, kind: "BUG", taskId: d.taskId, message: "Task " + d.taskId + " reopened: " + d.reason };
    return { id: id, ts: ts, from: "system", to: "all", kind: "STATUS", taskId: null, message: d.reason };
  });
}

function appendComms(log, events, cap) {
  cap = cap || 200;
  const next = log.concat(events);
  return next.length > cap ? next.slice(next.length - cap) : next;
}

function visaEvent(ts, from, to, kind, visaId, message) {
  return { id: visaId + "-" + kind + "-" + ts, ts: ts, from: from, to: to, kind: kind, taskId: null, message: message };
}

function findVisa(visas, id) {
  const v = visas.find(function (x) { return x.id === id; });
  if (!v) throw new Error("unknown visa " + id);
  return v;
}

function updateVisa(visas, id, to, patch) {
  const v = findVisa(visas, id);
  if (!canVisaTransition(v.status, to)) throw new Error("illegal visa " + v.status + " -> " + to);
  return visas.map(function (x) { return x.id === id ? Object.assign({}, x, patch, { status: to }) : x; });
}

function governanceApprove(visas, id, ts) {
  const next = updateVisa(visas, id, "GOV_CLEARED", { govApprovedAt: ts });
  const v = findVisa(next, id);
  return { visas: next, events: [visaEvent(ts, GOVERNANCE_DISTRICT, MILITARY_DISTRICT, "CLEARANCE", id, "Governance cleared visa " + id + " for " + agentName(v.agent) + "; sent to Military audit")] };
}

function militaryAudit(visas, id, approve, ts, reason) {
  reason = reason || "Military audit denied";
  if (!approve) {
    const denied = updateVisa(visas, id, "DENIED", { reason: reason });
    const dv = findVisa(denied, id);
    return { visas: denied, events: [visaEvent(ts, MILITARY_DISTRICT, dv.agent, "CLEARANCE", id, "Visa " + id + " denied by " + agentName(MILITARY_DISTRICT) + ": " + reason)] };
  }
  const next = updateVisa(visas, id, "GRANTED", { militaryAuditAt: ts });
  const v = findVisa(next, id);
  return { visas: next, events: [visaEvent(ts, MILITARY_DISTRICT, v.agent, "CLEARANCE", id, "Military audit passed: visa " + id + " GRANTED for " + agentName(v.agent))] };
}

function crossBorder(visas, id, ts) {
  const current = findVisa(visas, id);
  if (current.type === "API_BRIDGE" && !current.nodeStation) throw new Error("crossing refused: no agent stationed at node");
  const expiresAt = addSeconds(ts, current.ttlSeconds);
  const next = updateVisa(visas, id, "ACTIVE", { crossedAt: ts, expiresAt: expiresAt });
  return { visas: next, events: [visaEvent(ts, "system", current.agent, "BORDER", id, agentName(current.agent) + " crossed the gate to " + current.destination + ". TTL " + current.ttlSeconds + "s, expires " + expiresAt)] };
}

function sweepVisas(visas, ts) {
  const events = [];
  const next = visas.map(function (v) {
    if (v.status === "ACTIVE" && v.expiresAt !== null && Date.parse(v.expiresAt) <= Date.parse(ts)) {
      events.push(visaEvent(ts, "system", v.agent, "EXPIRY", v.id, "TTL ended for " + agentName(v.agent) + " at " + v.destination + "; visa " + v.id + " EXPIRED"));
      return Object.assign({}, v, { status: "EXPIRED" });
    }
    return v;
  });
  return { visas: next, events: events };
}

function gateStatus(visas) {
  return visas.some(function (v) { return v.status === "GRANTED" || v.status === "ACTIVE"; }) ? "OPEN" : "SECURED";
}

function reviewScore(t) {
  let h = 0;
  for (let i = 0; i < t.id.length; i++) h = (h * 31 + t.id.charCodeAt(i)) % 1000;
  return 60 + (h % 20) + 15 * (t.fixes || 0);
}

function progressWork(tasks, nowIso, tickId, minQ) {
  const events = [];
  const next = tasks.map(function (t, idx) {
    const ev = function (kind, from, to, msg) {
      events.push({ id: tickId + "-w" + idx, ts: nowIso, from: from, to: to, kind: kind, taskId: t.id, message: msg });
    };
    if (t.status === "ASSIGNED" && t.developer) {
      const p = (t.progress || 0) + 1;
      if (p < WORK_TICKS) return Object.assign({}, t, { progress: p });
      ev("STATUS", t.developer, LEAD, t.id + " complete, ready for review.");
      return Object.assign({}, t, { status: "IN_REVIEW", progress: 0, reviewer: null });
    }
    if (t.status === "ISSUE_OPEN" && t.fixer) {
      const p = (t.progress || 0) + 1;
      if (p < WORK_TICKS) return Object.assign({}, t, { progress: p });
      ev("FIX", t.fixer, VISITOR, "Fix pushed for " + t.id + ", requesting re-inspection.");
      return Object.assign({}, t, { status: "FIXED", progress: 0, fixes: (t.fixes || 0) + 1 });
    }
    if (t.status === "IN_REVIEW" && t.reviewer) {
      const p = (t.progress || 0) + 1;
      if (p < WORK_TICKS) return Object.assign({}, t, { progress: p });
      const score = reviewScore(t);
      if (score >= minQ) {
        ev("REVIEW", t.reviewer, LEAD, t.id + " approved, quality " + score + ".");
        return Object.assign({}, t, { status: "DONE", qualityScore: score, progress: 0 });
      }
      ev("BUG", t.reviewer, LEAD, t.id + " inspection found issues, quality " + score + ". Issue opened.");
      return Object.assign({}, t, { status: "ISSUE_OPEN", qualityScore: score, progress: 0, reviewer: null, fixer: null });
    }
    return t;
  });
  return { tasks: next, events: events };
}

function simTick(s, nowIso, cfg, cap) {
  cfg = cfg || DEFAULT_CONFIG;
  const tickId = "tick" + (s.tick + 1);
  const swept = sweepVisas(s.visas, nowIso);
  const worked = progressWork(s.tasks, nowIso, tickId, cfg.minQualityScore);
  let tasks = worked.tasks;
  const decisions = superviseOnce(tasks, cfg);
  decisions.forEach(function (d) {
    if (d.kind === "HOLD" || d.kind === "IDLE_REPORT") return;
    tasks = applyDecision(tasks, d);
  });
  let events = decisionsToComms(decisions, nowIso, tickId);
  let lastSystem = null;
  for (let i = s.comms.length - 1; i >= 0; i--) { if (s.comms[i].from === "system") { lastSystem = s.comms[i]; break; } }
  events = events.filter(function (e) { return !(e.from === "system" && lastSystem && lastSystem.message === e.message); });
  return {
    tick: s.tick + 1,
    tasks: tasks,
    visas: swept.visas,
    comms: appendComms(s.comms, swept.events.concat(worked.events, events), cap),
  };
}

function seedState(nowIso) {
  const now = Date.parse(nowIso);
  const at = function (m) { return new Date(now + m * 60000).toISOString(); };
  const tasks = [
    { id: "t1", title: "Schema and state", dependsOn: [], status: "DONE", developer: "torin-04", reviewer: "kora-02", fixer: null, qualityScore: 90, progress: 0, fixes: 0 },
    { id: "t2", title: "District rules", dependsOn: ["t1"], status: "IN_REVIEW", developer: "nyx-05", reviewer: "kora-02", fixer: null, qualityScore: null, progress: 0, fixes: 0 },
    { id: "t3", title: "Telemetry bridge", dependsOn: [], status: "ISSUE_OPEN", developer: "torin-04", reviewer: null, fixer: "cipher-03", qualityScore: null, progress: 0, fixes: 0 },
    { id: "t4", title: "Hierarchy tree", dependsOn: ["t2"], status: "QUEUED", developer: null, reviewer: null, fixer: null, qualityScore: null, progress: 0, fixes: 0 },
  ];
  const visas = [
    { id: "v-nyx-01", agent: "nyx-05", type: "API_BRIDGE", destination: "Raspberry Pi node (station: Torin-04)", status: "ACTIVE", ttlSeconds: 1200, requestedAt: at(-6), govApprovedAt: at(-5), militaryAuditAt: at(-4), crossedAt: at(-3), expiresAt: at(17), returnedAt: null, nodeStation: "torin-04", reason: null },
    { id: "v-kora-02", agent: "kora-02", type: "WEB_RECON", destination: "open web: docs review", status: "REQUESTED", ttlSeconds: 600, requestedAt: at(-1), govApprovedAt: null, militaryAuditAt: null, crossedAt: null, expiresAt: null, returnedAt: null, nodeStation: null, reason: null },
  ];
  const seedComms = [
    ["vance-01", "torin-04", "ASSIGN", "t1", "Task t1 assigned: schema and state."],
    ["torin-04", "vance-01", "STATUS", "t1", "t1 complete, ready for review."],
    ["kora-02", "vance-01", "REVIEW", "t1", "t1 approved, quality 90."],
    ["vance-01", "nyx-05", "ASSIGN", "t2", "Task t2 assigned: district rules."],
    ["kora-02", "torin-04", "BUG", "t3", "Telemetry bridge: null district id crash. Issue opened."],
    ["cipher-03", "kora-02", "FIX", "t3", "Fix pushed for t3, requesting re-inspection."],
    ["nyx-05", "governance", "CLEARANCE", null, "Visa v-nyx-01 requested: API bridge to Raspberry Pi node, station Torin-04."],
    ["governance", "military", "CLEARANCE", null, "Governance cleared v-nyx-01; sent to Military audit."],
    ["military", "nyx-05", "CLEARANCE", null, "Military audit passed: v-nyx-01 GRANTED."],
    ["nyx-05", "system", "BORDER", null, "Nyx-05 crossed the gate to the Raspberry Pi node. TTL started."],
  ];
  const comms = seedComms.map(function (c, i) {
    return { id: "seed-" + i, ts: at(-(seedComms.length - i) * 5), from: c[0], to: c[1], kind: c[2], taskId: c[3], message: c[4] };
  });
  return { tick: 0, tasks: tasks, visas: visas, comms: comms };
}
// ---- Parliamentary Assembly (port of supervisor.ts parliament section; same names) ----
