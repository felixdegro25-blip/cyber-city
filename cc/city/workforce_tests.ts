// Tests for the D9 labor market. Run: js-exec /workspace/user/cc/city/workforce_tests.ts
import { buildCitizenRoster } from "../supervisor.ts";
import { createLedger, verifyLedger } from "./economy.ts";
import { createWorkforce, laborTick, qualifies, bestJob, startingTier, tierIndex, summarize, TRAINING_TICKS, SALARY, type Job, type Worker, type WorkforceState } from "./workforce.ts";

const results: string[] = [];
let failures = 0;
function fail(m: string): never { throw new Error(m); }
function check(name: string, fn: () => void): void {
  try { fn(); results.push("PASS " + name); } catch (e) { failures++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}

const roster = buildCitizenRoster(200);
const job = (over: Partial<Job> = {}): Job => ({ id: "J1", employer: "Mint Dynamics", title: "Test role", requiredTier: "Junior", salary: 300, openings: 1, postedTick: 0, ...over });
const worker = (over: Partial<Worker> = {}): Worker => ({ citizenId: "W1", tier: "Junior", certs: ["Junior"], status: "FREE", employer: null, jobId: null, salary: 0, trainingTicksLeft: 0, ...over });

check("startingTier maps supervisor tiers onto skill tiers", () => {
  if (startingTier("Tier 0") !== "Junior" || startingTier("Tier 1") !== "Junior") fail("low tiers");
  if (startingTier("Tier 2") !== "Mid" || startingTier("Tier 3") !== "Specialist" || startingTier("Tier 4") !== "Lead") fail("high tiers");
});

check("createWorkforce: one worker per citizen, certificates cover every tier up to the starting tier", () => {
  const wf = createWorkforce(roster);
  if (Object.keys(wf.workers).length !== 200) fail("worker count");
  for (const w of Object.values(wf.workers)) {
    if (w.certs.length !== tierIndex(w.tier) + 1) fail("certs mismatch for " + w.citizenId);
    if (w.certs[w.certs.length - 1] !== w.tier) fail("top cert is not the tier");
  }
});

check("qualification gate: a Junior cannot take a Specialist job", () => {
  if (qualifies(worker({ tier: "Junior", certs: ["Junior"] }), job({ requiredTier: "Specialist" }))) fail("Junior qualified for Specialist");
  if (!qualifies(worker({ tier: "Specialist", certs: ["Junior", "Mid", "Specialist"] }), job({ requiredTier: "Specialist" }))) fail("Specialist rejected");
});

check("qualification gate: a worker who is not free cannot apply", () => {
  if (qualifies(worker({ status: "TRAINING" }), job())) fail("training worker qualified");
});

check("bestJob picks the highest salary the worker qualifies for, skipping closed jobs", () => {
  const board = [job({ id: "A", salary: 300 }), job({ id: "B", salary: 650, requiredTier: "Specialist" }), job({ id: "C", salary: 900, requiredTier: "Lead", openings: 0 })];
  const pick = bestJob(worker({ tier: "Specialist", certs: ["Junior", "Mid", "Specialist"] }), board);
  if (!pick || pick.id !== "B") fail("wrong job " + (pick ? pick.id : "none"));
});

check("hiring: a qualified free agent is hired and openings decrease", () => {
  const wf: WorkforceState = { tick: 0, board: [job()], workers: { W1: worker() } };
  const r = laborTick(wf, createLedger(), 1);
  if (r.state.workers.W1.status !== "EMPLOYED") fail("not hired");
  if (r.state.board.length !== 0) fail("filled job still listed");
});

check("hiring: no job ever has negative openings and no one is hired twice", () => {
  const board = [job({ openings: 2 })];
  const workers: Record<string, Worker> = { A: worker({ citizenId: "A" }), B: worker({ citizenId: "B" }), C: worker({ citizenId: "C" }) };
  const r = laborTick({ tick: 0, board, workers }, createLedger(), 1);
  const s = summarize(r.state);
  if (s.employed !== 2) fail("expected 2 hires, got " + s.employed);
  if (r.state.board.some((j) => j.openings < 0)) fail("negative openings");
  if (s.free + s.training !== 1) fail("third worker should stay unplaced");
});

check("upskilling: an unplaced worker enrolls, then graduates after TRAINING_TICKS with the next certificate", () => {
  let wf: WorkforceState = { tick: 0, board: [], workers: { W1: worker() } };
  let ledger = createLedger();
  let r = laborTick(wf, ledger, 1);
  if (r.state.workers.W1.status !== "TRAINING") fail("not enrolled");
  wf = r.state;
  for (let t = 2; t < 2 + TRAINING_TICKS - 1; t++) { r = laborTick(wf, ledger, t); wf = r.state; }
  if (wf.workers.W1.status !== "TRAINING") fail("graduated too early");
  r = laborTick(wf, ledger, 2 + TRAINING_TICKS - 1);
  const w = r.state.workers.W1;
  if (w.tier !== "Mid" || !w.certs.includes("Mid")) fail("graduation wrong: " + w.tier);
  if (!r.events.some((e) => e.kind === "ENROLLED" && e.citizenId === "W1" && e.text.includes("Specialist"))) fail("graduate did not re-enrol for Specialist in the same tick");
  if (!r.events.some((e) => e.kind === "GRADUATED")) fail("no graduation event");
});

check("graduate can then be hired into a Mid job", () => {
  const workers: Record<string, Worker> = { W1: worker({ status: "TRAINING", trainingTicksLeft: 1 }) };
  const board = [job({ requiredTier: "Mid", salary: 450 })];
  const r = laborTick({ tick: 0, board, workers }, createLedger(), 5);
  if (r.state.workers.W1.status !== "EMPLOYED" || r.state.workers.W1.salary !== 450) fail("not hired into Mid job");
});

check("Lead tier does not enroll again (nothing above Lead)", () => {
  const workers: Record<string, Worker> = { W1: worker({ tier: "Lead", certs: ["Junior", "Mid", "Specialist", "Lead"] }) };
  const r = laborTick({ tick: 0, board: [], workers }, createLedger(), 1);
  if (r.state.workers.W1.status !== "FREE") fail("Lead enrolled");
});

check("payroll: salaries are paid every PAY_INTERVAL ticks and the ledger stays balanced", () => {
  const workers: Record<string, Worker> = { W1: worker({ status: "EMPLOYED", employer: "RailCore", jobId: "J1", salary: SALARY.Junior }) };
  const r = laborTick({ tick: 0, board: [], workers }, createLedger(), 4);
  if (!r.events.some((e) => e.kind === "PAID")) fail("no payment at tick 4");
  if (r.ledger.wallets["W1"] !== round2(SALARY.Junior * 0.88)) fail("net pay wrong: " + r.ledger.wallets["W1"]);
  if (!verifyLedger(r.ledger)) fail("ledger unbalanced");
  const off = laborTick({ tick: 0, board: [], workers }, createLedger(), 3);
  if (off.events.some((e) => e.kind === "PAID")) fail("paid off-cycle");
});

check("full run: 200 citizens over 96 ticks keep the ledger balanced and produce hires and graduations", () => {
  let wf = createWorkforce(roster);
  let ledger = createLedger();
  let hires = 0, grads = 0;
  for (let t = 0; t < 96; t++) {
    const r = laborTick(wf, ledger, t);
    if (!verifyLedger(r.ledger)) fail("unbalanced at tick " + t);
    hires += r.events.filter((e) => e.kind === "HIRED").length;
    grads += r.events.filter((e) => e.kind === "GRADUATED").length;
    wf = r.state; ledger = r.ledger;
  }
  if (hires === 0) fail("no hires");
  if (grads === 0) fail("no graduations");
});

check("determinism: identical inputs give identical results", () => {
  const a = laborTick(createWorkforce(roster), createLedger(), 0);
  const b = laborTick(createWorkforce(roster), createLedger(), 0);
  if (JSON.stringify(a) !== JSON.stringify(b)) fail("not deterministic");
});

function round2(v: number): number { return Math.round(v * 100) / 100; }

console.log(results.join("\n"));
console.log(failures === 0 ? "D9 workforce: all " + results.length + " tests passed" : "D9 workforce: " + failures + " FAILED");
