// Civic suite: law ledger, certification record, graduate routing, qualification and cohort.
// Run: js-exec /workspace/user/cc/civic/tests.ts
import * as fs from "fs";
import { buildLawIndex, findStatute, gapsIn, type LedgerRow } from "./law_ledger.ts";
import { S13_ROWS, S14_ROWS, S15_ROWS } from "./seed_ledgers.ts";
import { buildCertLedger, validateCertLedger, type CertLedger } from "./certification.ts";
import { eligible, routeGraduates, type Graduate } from "./graduate_routing.ts";
import { emptyQueue } from "../queue/queue.ts";
import { runQualification, QUAL_MODULES, QUAL_PASS } from "./qualification.ts";
import { buildCohort, validateCohort, candidates, TEAMS } from "./cohort.ts";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}

// ---------- law ledger
const idx = buildLawIndex([...S14_ROWS, ...S15_ROWS]);
check("indexes GBl. 019, 020, 021 from S15", idx.statutes.map((s) => s.label).join(",") === "GBl. 019,GBl. 020,GBl. 021");
check("statutes are sorted by number", idx.statutes.every((s, i, a) => i === 0 || a[i - 1].gbl < s.gbl));
check("S14 passed motions are not given GBl numbers", idx.unnumberedPassed.map((u) => u.motionId).join(",") === "M-016,M-017,M-019");
check("S14 rejected motions are recorded as rejected", idx.rejected.length === 2);
check("gap report finds GBl. 016, 017, 018 missing", gapsIn(idx, 16, 21).join(",") === "16,17,18");
check("no gap inside an existing run", gapsIn(idx, 19, 21).length === 0);
check("lookup of an indexed statute works", findStatute(idx, "GBl. 020") !== null);
check("lookup of a missing statute returns null", findStatute(idx, "GBl. 016") === null);
check("duplicate GBl number is refused", (() => {
  const rows: LedgerRow[] = [
    { no: "GBl. 005", motionId: "A", title: "a", yes: 1, abstain: 0, sessionId: "S1" },
    { no: "GBl. 005", motionId: "B", title: "b", yes: 1, abstain: 0, sessionId: "S2" },
  ];
  try { buildLawIndex(rows); return false; } catch (e) { return true; }
})());
check("empty ledger gives an empty index", buildLawIndex([]).statutes.length === 0);
check("S13 ledger file on disk holds GBl. 001 through 015", (() => {
  const txt = fs.readFileSync("/workspace/user/cc/debate_logs/ledger_S13.json", "utf8");
  for (let n = 1; n <= 15; n++) if (txt.indexOf('"GBl. ' + String(n).padStart(3, "0") + '"') === -1) return false;
  return true;
})());
check("S15 ledger file on disk matches the seed rows", (() => {
  const txt = fs.readFileSync("/workspace/user/cc/debate_logs/ledger_S15.json", "utf8");
  return ["GBl. 019", "GBl. 020", "GBl. 021"].every((l) => txt.indexOf(l) !== -1);
})());

// ---------- certification record
const cl: CertLedger = buildCertLedger();
check("certification covers all 60 teachers", cl.total === 60);
check("all 60 teachers certified", cl.certified === 60 && cl.uncertified.length === 0);
check("certification record validates", validateCertLedger(cl).length === 0, validateCertLedger(cl).join("; "));
check("13 certified by audit, 47 by re-exam", cl.records.filter((r) => r.source === "AUDIT" && r.certified).length === 13 && cl.records.filter((r) => r.source === "REEXAM" && r.certified).length === 47);
check("certified record has every module passed", cl.records.every((r) => r.modules.length === 3 && r.modules.every((m) => m.passed)));
check("validator catches a certified teacher with a failed module", (() => {
  const bad: CertLedger = JSON.parse(JSON.stringify(cl));
  bad.records[0].modules[0].passed = false;
  return validateCertLedger(bad).some((e) => e.indexOf("without passing") !== -1);
})());
check("validator catches a missing teacher", (() => {
  const bad: CertLedger = JSON.parse(JSON.stringify(cl));
  bad.records.pop();
  return validateCertLedger(bad).some((e) => e.indexOf("covers") !== -1);
})());
check("validator catches a duplicate record", (() => {
  const bad: CertLedger = JSON.parse(JSON.stringify(cl));
  bad.records[1].teacherId = bad.records[0].teacherId;
  return validateCertLedger(bad).some((e) => e.indexOf("duplicate") !== -1);
})());

// ---------- graduate routing
const grads: Graduate[] = [
  { citizenId: "CIT-001", tier: "Mid", certified: true },
  { citizenId: "CIT-002", tier: "Junior", certified: true },
  { citizenId: "CIT-003", tier: "Specialist", certified: false },
  { citizenId: "CIT-004", tier: "Lead", certified: true },
];
check("eligible: certified Mid, Specialist, Lead", eligible(grads[0]) && eligible(grads[3]));
check("not eligible: uncertified or Junior", !eligible(grads[1]) && !eligible(grads[2]));
const q = routeGraduates(emptyQueue(), grads, 1000);
const qids = q.items.map((i) => i.id);
check("routes exactly the two eligible graduates", qids.length === 2 && qids.indexOf("GRAD-CIT-001") !== -1 && qids.indexOf("GRAD-CIT-004") !== -1);
check("routed tasks require the DEV role and build scope", q.items.every((i) => i.requiredRole === "DEV" && i.requiredScope === "tasks:build"));
check("routing is idempotent", routeGraduates(q, grads, 2000).items.length === 2);

// ---------- qualification
check("qualification is deterministic", JSON.stringify(runQualification("CIT-002")) === JSON.stringify(runQualification("CIT-002")));
check("qualification marks itself SIMULATED", runQualification("CIT-002").mode === "SIMULATED");
check("qualification pass requires every module at the threshold", (() => {
  for (const id of candidates(30)) {
    const r = runQualification(id);
    if (r.passed !== r.modules.every((m) => m.score >= QUAL_PASS)) return false;
  }
  return true;
})());
check("qualification has three modules", QUAL_MODULES.length === 3);

// ---------- cohort
const coh = buildCohort();
check("cohort of 30 validates", validateCohort(coh).length === 0, validateCohort(coh).join("; "));
check("cohort passed + failed equals size", coh.passed + coh.failed === coh.size);
check("team rosters equal passed count", TEAMS.reduce((n, t) => n + coh.teams[t].length, 0) === coh.passed);
check("cohort validator catches a released member who failed", (() => {
  const bad = JSON.parse(JSON.stringify(coh));
  const m = bad.members.find((x: any) => !x.result.passed);
  m.status = "RELEASED";
  return validateCohort(bad).length > 0;
})());

console.log("civic suite: " + pass + " passed, " + fail + " failed");
