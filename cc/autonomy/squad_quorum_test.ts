// Unit tests for Squad Quorum Resolve. Run: js-exec /workspace/user/cc/autonomy/squad_quorum_test.ts
import { emptyQuorumState, openMotion, castVote, apexVeto, resolveMotion, expireStale, quorumTick, tally, thresholdFor, defaultQuorumConfig, latestVotes, type Voter, type Vote, type QuorumState, type Scope } from "./squad_quorum.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }
function ok(c: boolean, msg: string) { if (!c) throw new Error(msg); }
const cfg = defaultQuorumConfig();

// Five squads and two chairs. Chairs weigh 2, so total eligible weight is 5 + 4 = 9.
const SQUADS: Voter[] = ["T1", "T2", "T3", "T4", "T5"].map((id) => ({ id, kind: "SQUAD" as const }));
const CHAIRS: Voter[] = ["D1-chair", "D2-chair"].map((id) => ({ id, kind: "CHAIR" as const }));
const ALL: Voter[] = SQUADS.concat(CHAIRS);

function vote(motionId: string, voterId: string, choice: "YES" | "NO", tick: number): Vote { return { motionId, voterId, choice, tick }; }
function open(s: QuorumState, id: string, scope: Scope, tick: number): QuorumState { return openMotion(s, { id, title: id, scope }, tick, cfg); }
const motion = (s: QuorumState, id: string) => s.motions.find((m) => m.id === id)!;

check("thresholds: standard is a simple majority, constitutional and inter-district need 66%", () => {
  eq(thresholdFor("STANDARD"), 0.5, "standard");
  eq(thresholdFor("CONSTITUTIONAL"), 0.66, "constitutional");
  eq(thresholdFor("INTER_DISTRICT"), 0.66, "inter-district");
});

check("weighting: a chair counts double, and participation is cast weight over eligible weight", () => {
  const s = castVote(open(emptyQuorumState(), "M1", "STANDARD", 1), vote("M1", "D1-chair", "YES", 2), ALL);
  const t = tally("M1", ALL, s.votes, cfg);
  eq(t.eligibleWeight, 9, "eligible weight");
  eq(t.yes, 2, "chair weight 2");
  eq(t.castWeight, 2, "cast weight");
});

check("votes from non-eligible voters are ignored in the tally", () => {
  const s = castVote(open(emptyQuorumState(), "M2", "STANDARD", 1), vote("M2", "T1", "YES", 2), ALL);
  const outsider: Vote = { motionId: "M2", voterId: "OUTSIDER", choice: "YES", tick: 2 };
  const t = tally("M2", ALL, s.votes.concat([outsider]), cfg);
  eq(t.yes, 1, "outsider not counted");
});

check("latest vote wins: a voter can change their mind, and is counted once", () => {
  let s = open(emptyQuorumState(), "M3", "STANDARD", 1);
  s = castVote(s, vote("M3", "T1", "YES", 2), ALL);
  s = castVote(s, vote("M3", "T1", "NO", 3), ALL);
  const latest = latestVotes(s.votes, "M3");
  eq(latest.get("T1")!.choice, "NO", "latest choice");
  eq(tally("M3", ALL, s.votes, cfg).yes, 0, "not double-counted");
});

check("standard motion passes on a simple majority", () => {
  let s = open(emptyQuorumState(), "S1", "STANDARD", 1);
  for (const v of SQUADS.concat([CHAIRS[0]])) s = castVote(s, vote("S1", v.id, "YES", 3), ALL);
  for (const v of [CHAIRS[1]]) s = castVote(s, vote("S1", v.id, "NO", 3), ALL);
  const r = resolveMotion(s, "S1", ALL, 4, cfg);
  eq(motion(r.state, "S1").status, "PASSED", "passed");
});

check("standard motion is rejected when the yes share is not above a majority", () => {
  let s = open(emptyQuorumState(), "S2", "STANDARD", 1);
  for (const v of ["T1", "T2"]) s = castVote(s, vote("S2", v, "YES", 3), ALL);
  for (const v of ["T3", "T4", "T5", "D1-chair", "D2-chair"]) s = castVote(s, vote("S2", v, "NO", 3), ALL);
  const r = resolveMotion(s, "S2", ALL, 4, cfg);
  eq(motion(r.state, "S2").status, "REJECTED", "rejected");
});

check("constitutional motion needs 66%, so 60% yes is not enough", () => {
  // Yes weight 6 of 9 cast is 67%, which passes. Yes weight 5 of 9 is 56%, which fails the 66% bar.
  let s = open(emptyQuorumState(), "C1", "CONSTITUTIONAL", 1);
  for (const v of ["T1", "T2", "T3", "T4", "T5"]) s = castVote(s, vote("C1", v, "YES", 3), ALL);
  s = castVote(s, vote("C1", "D1-chair", "NO", 3), ALL);
  s = castVote(s, vote("C1", "D2-chair", "NO", 3), ALL);
  const r = resolveMotion(s, "C1", ALL, 4, cfg);
  eq(motion(r.state, "C1").status, "REJECTED", "5 of 9 yes is below 66%");
});

check("constitutional motion passes at 66% or more", () => {
  let s = open(emptyQuorumState(), "C2", "CONSTITUTIONAL", 1);
  for (const v of ["T1", "T2", "T3", "T4", "T5", "D1-chair"]) s = castVote(s, vote("C2", v, "YES", 3), ALL);
  s = castVote(s, vote("C2", "D2-chair", "NO", 3), ALL);
  const r = resolveMotion(s, "C2", ALL, 4, cfg);
  eq(motion(r.state, "C2").status, "PASSED", "7 of 9 yes passes");
});

check("quorum: a motion with participation below 60% is not decided at the deadline", () => {
  let s = open(emptyQuorumState(), "Q1", "STANDARD", 1);
  s = castVote(s, vote("Q1", "T1", "YES", 2), ALL);
  const r = resolveMotion(s, "Q1", ALL, motion(s, "Q1").deadlineTick, cfg);
  eq(motion(r.state, "Q1").status, "DEFERRED", "deferred, not decided");
  ok(r.actions.some((a) => a.kind === "REOPEN"), "reopen action emitted");
});

check("quorum: a decision is held until the window closes or everyone has voted", () => {
  let s = open(emptyQuorumState(), "W1", "STANDARD", 1);
  for (const v of ALL.slice(0, 6)) s = castVote(s, vote("W1", v.id, "YES", 2), ALL); // 6 of 7 voted, so the window is still open
  const early = resolveMotion(s, "W1", ALL, 2, cfg);
  eq(motion(early.state, "W1").status, "OPEN", "still open before the window closes");
});

check("early close: once every eligible voter has voted, the motion resolves before the deadline", () => {
  let s = open(emptyQuorumState(), "W2", "STANDARD", 1);
  for (const v of ALL) s = castVote(s, vote("W2", v.id, "YES", 2), ALL);
  const r = resolveMotion(s, "W2", ALL, 2, cfg);
  eq(motion(r.state, "W2").status, "PASSED", "passed early");
});

check("timeout: no quorum at the deadline is recorded as EXPIRED, then DEFERRED once", () => {
  let s = open(emptyQuorumState(), "T-1", "STANDARD", 1);
  const r = resolveMotion(s, "T-1", ALL, motion(s, "T-1").deadlineTick + 1, cfg);
  ok(r.state.ledger.some((e) => e.kind === "EXPIRED" && e.motionId === "T-1"), "EXPIRED in ledger");
  eq(motion(r.state, "T-1").status, "DEFERRED", "first timeout defers");
  eq(motion(r.state, "T-1").deferrals, 1, "one deferral");
});

check("timeout: a second expiry without quorum escalates to APEX-00", () => {
  let s = open(emptyQuorumState(), "T-2", "STANDARD", 1);
  s = resolveMotion(s, "T-2", ALL, 7, cfg).state;
  const r = resolveMotion(s, "T-2", ALL, motion(s, "T-2").deadlineTick + 1, cfg);
  eq(motion(r.state, "T-2").status, "ESCALATED", "escalated after second timeout");
  ok(r.actions.some((a) => a.kind === "ESCALATE_TO_APEX"), "escalation action");
});

check("tie: an unequal weighted split (4 vs 5) is decided, not escalated", () => {
  let s = open(emptyQuorumState(), "TIE", "STANDARD", 1);
  for (const v of ["T1", "T2", "D1-chair"]) s = castVote(s, vote("TIE", v, "YES", 3), ALL);
  for (const v of ["T3", "T4", "T5", "D2-chair"]) s = castVote(s, vote("TIE", v, "NO", 3), ALL);
  const r = resolveMotion(s, "TIE", ALL, 7, cfg);
  ok(motion(r.state, "TIE").status !== "ESCALATED", "not a tie, so no escalation");
});

check("tie: a true weighted tie is escalated to APEX-00", () => {
  // Yes = T1 + T2 + D1-chair = 1+1+2 = 4. No = T3 + T4 + D2-chair = 1+1+2 = 4. T5 abstains.
  let s = open(emptyQuorumState(), "TIE2", "STANDARD", 1);
  for (const v of ["T1", "T2", "D1-chair"]) s = castVote(s, vote("TIE2", v, "YES", 3), ALL);
  for (const v of ["T3", "T4", "D2-chair"]) s = castVote(s, vote("TIE2", v, "NO", 3), ALL);
  const r = resolveMotion(s, "TIE2", ALL, 7, cfg);
  eq(motion(r.state, "TIE2").status, "ESCALATED", "escalated on a 4 to 4 weighted tie");
  ok(r.state.ledger.some((e) => e.kind === "TIE_ESCALATED"), "tie ledger entry");
});

check("APEX veto: overrides a PASSED motion and marks it VETOED", () => {
  let s = open(emptyQuorumState(), "V1", "STANDARD", 1);
  for (const v of ALL) s = castVote(s, vote("V1", v.id, "YES", 2), ALL);
  s = resolveMotion(s, "V1", ALL, 2, cfg).state;
  eq(motion(s, "V1").status, "PASSED", "precondition: passed");
  const v = apexVeto(s, "V1", 3);
  eq(motion(v.state, "V1").status, "VETOED", "vetoed");
  eq(v.action.kind, "APEX_ALERT", "alert action");
});

check("APEX veto: works on an open motion at any tick", () => {
  const s = open(emptyQuorumState(), "V2", "CONSTITUTIONAL", 1);
  const v = apexVeto(s, "V2", 2);
  eq(motion(v.state, "V2").status, "VETOED", "vetoed while open");
});

check("APEX veto: cannot be applied twice, and blocks further resolution", () => {
  let s = open(emptyQuorumState(), "V3", "STANDARD", 1);
  s = apexVeto(s, "V3", 2).state;
  let threw = false;
  try { apexVeto(s, "V3", 3); } catch { threw = true; }
  ok(threw, "second veto rejected");
  const r = resolveMotion(s, "V3", ALL, 9, cfg);
  eq(motion(r.state, "V3").status, "VETOED", "resolution does not revive a vetoed motion");
});

check("ledger: OPENED, VOTE, outcome and VETOED events are all recorded with tick", () => {
  let s = open(emptyQuorumState(), "L1", "STANDARD", 1);
  s = castVote(s, vote("L1", "T1", "YES", 2), ALL);
  s = apexVeto(s, "L1", 3).state;
  const kinds = s.ledger.filter((e) => e.motionId === "L1").map((e) => e.kind);
  eq(kinds.join(","), "OPENED,VOTE,VETOED", "ledger order");
  eq(s.ledger[s.ledger.length - 1].tick, 3, "veto tick");
});

check("ledger is append-only: seq increases and earlier rows are kept", () => {
  let s = open(emptyQuorumState(), "L2", "STANDARD", 1);
  const before = s.ledger.slice();
  s = castVote(s, vote("L2", "T1", "YES", 2), ALL);
  eq(s.ledger.slice(0, before.length).map((e) => e.seq).join(","), before.map((e) => e.seq).join(","), "prior rows intact");
  ok(s.ledger[s.ledger.length - 1].seq > before[before.length - 1].seq, "seq increases");
});

check("votes after the deadline are rejected", () => {
  const s = open(emptyQuorumState(), "D9", "STANDARD", 1);
  let threw = false;
  try { castVote(s, vote("D9", "T1", "YES", 99), ALL); } catch { threw = true; }
  ok(threw, "late vote rejected");
});

check("votes for a closed motion are rejected", () => {
  let s = open(emptyQuorumState(), "C9", "STANDARD", 1);
  s = apexVeto(s, "C9", 2).state;
  let threw = false;
  try { castVote(s, vote("C9", "T1", "YES", 3), ALL); } catch { threw = true; }
  ok(threw, "vote on closed motion rejected");
});

check("votes from a voter outside the roster are rejected", () => {
  const s = open(emptyQuorumState(), "E1", "STANDARD", 1);
  let threw = false;
  try { castVote(s, vote("E1", "GHOST", "YES", 2), ALL); } catch { threw = true; }
  ok(threw, "non-eligible voter rejected");
});

check("duplicate motion ids are rejected", () => {
  const s = open(emptyQuorumState(), "DUP", "STANDARD", 1);
  let threw = false;
  try { open(s, "DUP", "STANDARD", 2); } catch { threw = true; }
  ok(threw, "duplicate rejected");
});

check("expireStale marks past-deadline open motions EXPIRED with no decision", () => {
  const s = open(emptyQuorumState(), "X1", "STANDARD", 1);
  const e = expireStale(s, motion(s, "X1").deadlineTick + 2);
  eq(motion(e, "X1").status, "EXPIRED", "expireStale marks the motion EXPIRED");
  ok(e.ledger.some((x) => x.kind === "EXPIRED" && x.motionId === "X1"), "EXPIRED recorded");
});

check("quorumTick resolves every open motion whose window has closed", () => {
  let s = open(emptyQuorumState(), "A", "STANDARD", 1);
  s = open(s, "B", "STANDARD", 1);
  for (const v of ALL) s = castVote(s, vote("A", v.id, "YES", 2), ALL);
  const r = quorumTick({ state: s, voters: ALL, tick: 2 });
  eq(motion(r.state, "A").status, "PASSED", "A passed");
  eq(motion(r.state, "B").status, "OPEN", "B still open");
});

check("terminal motions are never changed by a later tick", () => {
  let s = open(emptyQuorumState(), "T9", "STANDARD", 1);
  s = apexVeto(s, "T9", 2).state;
  const r = quorumTick({ state: s, voters: ALL, tick: 99 });
  eq(motion(r.state, "T9").status, "VETOED", "still vetoed");
});

check("inputs are not mutated", () => {
  const s = open(emptyQuorumState(), "M9", "STANDARD", 1);
  const snap = JSON.stringify(s);
  quorumTick({ state: s, voters: ALL, tick: 99 });
  eq(JSON.stringify(s), snap, "input unchanged");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "SQUAD QUORUM TESTS PASSED (" + results.length + ")" : "SQUAD QUORUM TESTS FAILED: " + failed);
