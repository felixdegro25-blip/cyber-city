// Test runner for parliament_hybrid.ts: runs a full session (virtual pacing), checks invariants, prints the German protocol.
import { runHybridSession, renderProtocol, MOTIONS_DE, heuristicReasoner, makeRng, type HybridConfig } from "./parliament_hybrid.ts";

const cfg: HybridConfig = { sessionNumber: 14, startIso: "2026-12-09T11:30:00+01:00", motionSlotMinutes: 3, absentCount: 8, seed: 14 };
const s = await runHybridSession(cfg);
const failures: string[] = [];
const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };

check(s.agenda.invitedDelegates === 38, "invited != 38");
check(s.agenda.topics.length === MOTIONS_DE.length, "topic count");
check(s.closing.results.length === MOTIONS_DE.length, "vote count");
for (const r of s.closing.results) {
  check(r.ja + r.nein + r.enth === Object.keys(r.votes).length, "tally mismatch " + r.motionId);
  check((r.outcome === "ANGENOMMEN") === (r.ja > r.nein), "outcome rule " + r.motionId);
}
check(/^[0-9]+ von 38$/.test(s.closing.attendance), "attendance format");
check(s.closing.topicBullets.length === MOTIONS_DE.length, "bullets");
check(s.dispatches.length > 0 && s.dispatches.every((d) => d.text.length > 0), "dispatches");
check(s.closing.redeprotokoll.length > 0, "transcript");

// Determinism: same seed, same result.
const again = await runHybridSession(cfg);
check(JSON.stringify(again.closing.results) === JSON.stringify(s.closing.results), "non-deterministic");

// Pacing: a real waiter is called once per slot step; total wait = session length.
let waited = 0;
const paced = await runHybridSession({ ...cfg, wait: (ms) => { waited += ms; return Promise.resolve(); } }, MOTIONS_DE, heuristicReasoner());
check(waited >= MOTIONS_DE.length * 3 * 60000, "pacing too short: " + waited);
check(paced.closing.results.length === MOTIONS_DE.length, "paced run incomplete");

console.log(renderProtocol(s));
console.log("\n--- CHECKS ---");
console.log(failures.length === 0 ? "ALL CHECKS PASSED" : "FAILURES:\n" + failures.join("\n"));
console.log("Scheduled minutes:", s.agenda.scheduledMinutes, "| waited (paced run):", waited / 60000, "min | seed rng sample:", makeRng(1)());
