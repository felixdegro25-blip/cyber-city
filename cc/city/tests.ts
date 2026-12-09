// Tests for the City modules. Run: js-exec /workspace/user/cc/city/tests.ts
import { buildCitizenRoster } from "../supervisor.ts";
import { createLedger, payShift, transfer, fine, balanceOf, verifyLedger, LedgerError, WAGE_PER_SHIFT, TREASURY } from "./economy.ts";
import { targetFor, migrateRoster, KKH_DISTRICT, CAMPUS_DISTRICT } from "./migration.ts";
import { generateIncidents, dispatch, resolve, SQUADS } from "./incidents.ts";
import { runReferendum, opinionOf, CITY_MOTIONS, VOTE_BAND } from "./referendum.ts";
import { compileNewsletter } from "./news.ts";
import { filePetition, advancePetition, petitionsFor } from "./petitions.ts";
import { sanctionFor, processOffence, onProbation, logCheck, applyFineIfDue, FINE_AMOUNT } from "./justice.ts";
import { applyPatch, UPDATE_DISTRICT, type PatchRecord } from "./patches.ts";
import { createCity, tick, dailyNewsletter } from "./engine.ts";

const results: string[] = [];
let failures = 0;
function fail(m: string): never { throw new Error(m); }
function check(name: string, fn: () => void): void {
  try { fn(); results.push("PASS " + name); } catch (e) { failures++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function expectThrow(fn: () => unknown): boolean { try { fn(); return false; } catch { return true; } }

const roster = buildCitizenRoster(200);

check("roster: 200 citizens, every one has a referendum opinion on every motion", () => {
  if (roster.length !== 200) fail("roster size " + roster.length);
  for (const m of CITY_MOTIONS) {
    const r = runReferendum(roster, m);
    if (r.opinions.length !== 200) fail("opinions " + r.opinions.length);
    if (r.totals.yes + r.totals.no + r.totals.abstain !== 200) fail("tally does not sum to 200");
  }
});

check("referendum: deterministic for same input", () => {
  const a = runReferendum(roster, CITY_MOTIONS[0]);
  const b = runReferendum(roster, CITY_MOTIONS[0]);
  if (JSON.stringify(a) !== JSON.stringify(b)) fail("not deterministic");
});

check("referendum: opinions are independent (not all identical)", () => {
  const r = runReferendum(roster, CITY_MOTIONS[1]);
  const kinds = new Set(r.opinions.map((o) => o.vote));
  if (kinds.size < 2) fail("all citizens voted the same way");
  const supports = new Set(r.opinions.map((o) => o.support));
  if (supports.size < 20) fail("supports too uniform");
});

check("referendum: high-burnout Shift C citizens support shorter hours less than low-burnout Shift A", () => {
  const sample = roster.filter((c) => c.shift === "Shift C" && c.burnout >= 70);
  const low = roster.filter((c) => c.shift === "Shift A" && c.burnout <= 30);
  if (sample.length === 0 || low.length === 0) fail("sample empty: sample " + sample.length + ", low " + low.length);
  const sup = (arr: typeof roster) => arr.reduce((s, c) => s + opinionOf(c, CITY_MOTIONS[0]).support, 0) / arr.length;
  if (!(sup(sample) < sup(low))) fail("expected high-burnout Shift C support below low-burnout Shift A support");
});

check("referendum: a citizen's vote matches the banded support value", () => {
  for (const c of roster.slice(0, 40)) {
    const op = opinionOf(c, CITY_MOTIONS[2]);
    const expected = op.support > VOTE_BAND ? "YES" : op.support < -VOTE_BAND ? "NO" : "ABSTAIN";
    if (op.vote !== expected) fail("vote/support mismatch for " + c.id);
  }
});

check("economy: wage and tax credited per shift; treasury holds tax; ledger balanced", () => {
  const c = roster[0];
  const l = payShift(createLedger(), c, 0);
  const net = WAGE_PER_SHIFT[c.shift] * 0.88;
  if (Math.abs(balanceOf(l, c.id) - net) > 0.01) fail("net pay wrong: " + balanceOf(l, c.id));
  if (Math.abs(balanceOf(l, TREASURY) - WAGE_PER_SHIFT[c.shift] * 0.12) > 0.01) fail("treasury tax wrong");
  if (!verifyLedger(l)) fail("ledger not balanced");
  if (l.txs.length !== 2) fail("expected 2 transactions, got " + l.txs.length);
});

check("economy: transfer rejects overdraft and self transfer", () => {
  const l = createLedger();
  if (!expectThrow(() => transfer(l, "A", "B", 10, 0))) fail("overdraft allowed");
  if (!expectThrow(() => transfer({ ...l, wallets: { A: 50 }, minted: 50 }, "A", "A", 10, 0))) fail("self transfer allowed");
});

check("economy: fine is capped at the available balance", () => {
  const base = { ...createLedger(), wallets: { X: 20 }, minted: 20 };
  const out = fine(base, "X", FINE_AMOUNT, 1, "test");
  if (balanceOf(out, "X") !== 0) fail("balance should be zero after capped fine");
  if (!verifyLedger(out)) fail("ledger unbalanced after fine");
});

check("economy: ledger rejects non-positive amounts", () => {
  if (!expectThrow(() => transfer({ ...createLedger(), wallets: { A: 5 }, minted: 5 }, "A", "B", 0, 0))) fail("zero amount accepted");
  if (!expectThrow(() => { throw new LedgerError("x"); })) fail("LedgerError not thrown");
});

check("migration: burnout over threshold goes to hospital D2", () => {
  const ill = { ...roster[0], burnout: 99, status: "ON_DUTY" as const };
  if (targetFor(ill, 10).district !== KKH_DISTRICT) fail("burnout 99 not sent to D2");
});

check("migration: campus trainees go to D3; on-duty to home work district", () => {
  const trainee = { ...roster[1], status: "IN_TRAINING" as const, burnout: 10 };
  if (targetFor(trainee, 10).district !== CAMPUS_DISTRICT) fail("trainee not at campus");
  const worker = { ...roster[2], status: "ON_DUTY" as const, burnout: 10 };
  if (targetFor(worker, 10).district !== worker.home) fail("worker not at work");
});

check("migration: moves are logged and roster size is preserved", () => {
  const out = migrateRoster(roster, 9);
  if (out.roster.length !== 200) fail("roster size changed");
  for (const m of out.moves) if (m.from === m.to) fail("move with no change logged");
});

check("incidents: generation is deterministic and only uses city districts", () => {
  const a = generateIncidents(42);
  const b = generateIncidents(42);
  if (JSON.stringify(a) !== JSON.stringify(b)) fail("not deterministic");
  for (const i of a) if (!["D1", "D2", "D3", "D4", "D5", "D6", "D7"].includes(i.district)) fail("bad district " + i.district);
});

check("incidents: dispatch assigns open incidents to squads and resolve enforces ownership", () => {
  const list = [
    { id: "INC-a", kind: "SPIKE" as const, district: "D1" as const, severity: 3, tick: 0, status: "OPEN" as const, squad: null },
    { id: "INC-b", kind: "POWER_ANOMALY" as const, district: "D4" as const, severity: 1, tick: 0, status: "OPEN" as const, squad: null },
  ];
  const d = dispatch(list);
  if (d.some((i) => i.status !== "ASSIGNED" || !i.squad)) fail("not all assigned");
  if (d[0].squad !== SQUADS[0]) fail("highest severity not to first squad");
  const r = resolve(d, "INC-a", SQUADS[0]);
  if (r.find((i) => i.id === "INC-a")?.status !== "RESOLVED") fail("not resolved");
  if (!expectThrow(() => resolve(d, "INC-a", SQUADS[1]))) fail("wrong squad allowed to resolve");
});

check("petitions: file, advance, and reject illegal backward move", () => {
  let list = filePetition([], { citizenId: "CIT-001", district: "D1", target: "D1_GOVERNANCE", subject: "Shorter shifts", body: "Please review shift length.", filedTick: 1 });
  if (list.length !== 1 || list[0].status !== "FILED") fail("not filed");
  list = advancePetition(list, list[0].id, "UNDER_REVIEW");
  list = advancePetition(list, list[0].id, "ANSWERED");
  if (!expectThrow(() => advancePetition(list, list[0].id, "FILED"))) fail("backward move allowed");
  if (petitionsFor(list, "FELIX").length !== 0) fail("filter wrong");
});

check("petitions: empty subject and oversize body rejected", () => {
  if (!expectThrow(() => filePetition([], { citizenId: "CIT-001", district: "D1", target: "FELIX", subject: "  ", body: "x", filedTick: 0 }))) fail("empty subject accepted");
  if (!expectThrow(() => filePetition([], { citizenId: "CIT-001", district: "D1", target: "FELIX", subject: "ok", body: "x".repeat(2001), filedTick: 0 }))) fail("oversize body accepted");
});

check("justice: escalation warning, probation, then fine", () => {
  if (sanctionFor(0) !== "WARNING" || sanctionFor(1) !== "PROBATION" || sanctionFor(2) !== "FINE") fail("escalation wrong");
  let recs = processOffence({}, roster[0], 0).records;
  recs = processOffence(recs, roster[0], 5).records;
  if (!onProbation(recs, roster[0].id, 6)) fail("not on probation");
  if (onProbation(recs, roster[0].id, 1000)) fail("probation never ends");
});

check("justice: fine is applied only for FINE sanction and log check flags mismatches", () => {
  let recs = processOffence({}, roster[0], 0).records;
  recs = processOffence(recs, roster[0], 1).records;
  recs = processOffence(recs, roster[0], 2).records;
  const base = { ...createLedger(), wallets: { [roster[0].id]: 200 }, minted: 200 };
  const after = applyFineIfDue(base, recs[roster[0].id], 2);
  if (balanceOf(after, roster[0].id) !== 200 - FINE_AMOUNT) fail("fine not applied");
  if (applyFineIfDue(base, { citizenId: "X", offences: 1, sanction: "WARNING", probationUntilTick: null }, 0) !== base) fail("warning charged a fine");
  if (logCheck(8, 8).ok !== true || logCheck(9, 8).ok !== false) fail("log check wrong");
});

check("patches: D8 accepts a compiling patch to a known agent and rejects others", () => {
  const reg = new Set(["alpha-01", "alpha-02"]);
  let applied: PatchRecord[] = [];
  applied = applyPatch(reg, applied, { id: "P1", kind: "COMPILE", targetAgent: "alpha-01", description: "fix", compiles: true });
  applied = applyPatch(reg, applied, { id: "P2", kind: "REFACTOR", targetAgent: "alpha-02", description: "x", compiles: false });
  applied = applyPatch(reg, applied, { id: "P3", kind: "REFACTOR", targetAgent: "ghost", description: "x", compiles: true });
  if (applied[0].status !== "APPLIED" || applied[1].status !== "REJECTED" || applied[2].status !== "REJECTED") fail("patch decisions wrong");
  if (UPDATE_DISTRICT !== "D8") fail("D8 not the update district");
});

check("newsletter: compiles all log sections into one edition", () => {
  const out = compileNewsletter({ day: "Wednesday, December 9, 2026", incidents: [], moves: [], txs: [], referenda: [], petitionsFiled: 2, justiceActions: 1 });
  if (!out.includes("DAILY NEWSLETTER") || !out.includes("Petitions filed: 2") || !out.includes("Justice actions (D6): 1")) fail("sections missing");
});

check("engine: ticks keep ledger balanced and produce a newsletter over several ticks", () => {
  let s = createCity(roster);
  const reports = [];
  for (let t = 0; t < 8; t++) {
    const r = tick(s, 7 + t);
    if (!r.balanced) fail("ledger unbalanced at tick " + t);
    reports.push(r);
    s = r.state;
  }
  const news = dailyNewsletter("Wednesday, December 9, 2026", reports, 0, 0);
  if (!news.includes("Referendum M-01")) fail("referendum missing from newsletter (expected at tick 0)");
  if (s.ledger.txs.filter((t) => t.kind === "WAGE").length === 0) fail("no wages paid");
});

console.log(results.join("\n"));
console.log(failures === 0 ? "cyber-city city modules: all " + results.length + " tests passed" : "cyber-city city modules: " + failures + " FAILED");
