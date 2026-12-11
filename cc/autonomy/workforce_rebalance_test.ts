// Unit tests for Workforce Rebalance. Run: js-exec /workspace/user/cc/autonomy/workforce_rebalance_test.ts
import { rebalanceTick, classify, loadPerUnit, emptyRebalanceState, defaultRebalanceConfig, type SquadLoad, type RebalanceState } from "./workforce_rebalance.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }
function ok(c: boolean, msg: string) { if (!c) throw new Error(msg); }
function sq(name: string, members: string[], queued: number, inProgress: number): SquadLoad { return { name, members, queued, inProgress }; }
const cfg = defaultRebalanceConfig();
const st = (): RebalanceState => emptyRebalanceState();
const total = (squads: SquadLoad[], reserve: string[]) => squads.reduce((n, s) => n + s.members.length, 0) + reserve.length;

check("loadPerUnit divides total backlog by size", () => {
  eq(loadPerUnit(sq("T1", ["a", "b"], 3, 1)), 2, "4 work over 2 units");
});

check("loadPerUnit: empty squad with work is infinite, empty idle squad is zero", () => {
  eq(loadPerUnit(sq("T9", [], 2, 0)), Infinity, "no units with work");
  eq(loadPerUnit(sq("T9", [], 0, 0)), 0, "no units no work");
});

check("classify flags overloaded above the ratio and underutilized above the floor", () => {
  const squads = [sq("T1", ["a", "b"], 10, 0), sq("T6", ["c", "d", "e"], 0, 0), sq("T2", ["f"], 1, 0)];
  const c = classify(squads, cfg);
  eq(c.overloaded.join(","), "T1", "T1 overloaded");
  eq(c.underutilized.join(","), "T6", "T6 underutilized (idle, has spare units)");
});

check("classify never marks a squad at the minimum size as underutilized", () => {
  const c = classify([sq("T6", ["c"], 0, 0)], cfg);
  eq(c.underutilized.length, 0, "single unit cannot donate");
});

check("reserve allocation: reserve unit goes to an overloaded squad", () => {
  const squads = [sq("T2", ["b1"], 9, 0)];
  const r = rebalanceTick({ squads, reserve: ["W1", "W2"], state: st(), tick: 1 });
  eq(r.squads[0].members.length, 2, "T2 gained a unit");
  eq(r.reserve.length, 1, "reserve reduced by one");
  eq(r.shifts[0].reason, "RESERVE_ALLOCATION", "reason");
  eq(r.shifts[0].fromSquad, null, "from reserve");
  eq(r.shifts[0].toSquad, "T2", "to T2");
});

check("reserve allocation: multiple overloaded squads, most loaded first", () => {
  const squads = [sq("T1", ["a"], 4, 0), sq("T2", ["b"], 20, 0)];
  const r = rebalanceTick({ squads, reserve: ["W1", "W2"], state: st(), tick: 1 });
  eq(r.shifts[0].toSquad, "T2", "T2 served first");
  eq(r.shifts[1].toSquad, "T1", "T1 served second");
});

check("squad shift: low-load T6 donates a unit to bottleneck T2 when no reserve exists", () => {
  const squads = [sq("T2", ["b1", "b2"], 12, 0), sq("T6", ["c1", "c2", "c3"], 0, 0)];
  const r = rebalanceTick({ squads, reserve: [], state: st(), tick: 1 });
  const t2 = r.squads.find((s) => s.name === "T2")!;
  const t6 = r.squads.find((s) => s.name === "T6")!;
  eq(t2.members.length, 3, "T2 gained one");
  eq(t6.members.length, 2, "T6 lost one");
  eq(r.shifts[0].reason, "SQUAD_SHIFT", "reason");
  eq(r.shifts[0].fromSquad, "T6", "from T6");
  eq(r.shifts[0].toSquad, "T2", "to T2");
});

check("minimum floor: a donor at MIN_SQUAD_SIZE is never drained below it", () => {
  const squads = [sq("T2", ["b1"], 30, 0), sq("T6", ["c1"], 0, 0)];
  const r = rebalanceTick({ squads, reserve: [], state: st(), tick: 1 });
  const t6 = r.squads.find((s) => s.name === "T6")!;
  ok(t6.members.length >= cfg.minSquadSize, "T6 kept at least the floor");
  eq(r.shifts.length, 0, "no shift from a squad at the floor");
});

check("minimum floor holds across many ticks of pressure", () => {
  let squads = [sq("T2", ["b1"], 50, 0), sq("T6", ["c1", "c2"], 0, 0)];
  let s = st();
  for (let t = 1; t <= 10; t++) {
    const r = rebalanceTick({ squads, reserve: [], state: s, tick: t * 10 });
    squads = r.squads; s = r.state;
    for (const x of squads) ok(x.members.length >= cfg.minSquadSize, x.name + " below floor at tick " + t * 10);
  }
});

check("cooldown: a unit that just moved is not moved again inside the window", () => {
  const squads = [sq("T2", ["b1"], 30, 0), sq("T6", ["c1", "c2"], 0, 0)];
  const first = rebalanceTick({ squads, reserve: ["W1"], state: st(), tick: 10 });
  const moved = first.shifts.map((x) => x.unit);
  // Next tick: T2 is still overloaded and the only reserve unit just moved (none left). Try shifting again.
  const second = rebalanceTick({ squads: first.squads, reserve: first.reserve, state: first.state, tick: 11, config: { cooldownTicks: 3 } });
  for (const x of second.shifts) ok(moved.indexOf(x.unit) === -1 || x.tick - (first.state.lastMoved[x.unit] ?? -99) >= 3, "unit " + x.unit + " moved inside cooldown");
});

check("anti-oscillation: a unit does not bounce straight back to the squad it left", () => {
  // T6 gave c1 to T2 at tick 10. At tick 11 T6 is overloaded and T2 is underused, so c1 must not return to T6 inside the window.
  const state: RebalanceState = { version: 1, seq: 1, lastMoved: { c1: 10 }, ledger: [{ seq: 1, tick: 10, unit: "c1", count: 1, fromSquad: "T6", toSquad: "T2", reason: "SQUAD_SHIFT" }] };
  const squads = [sq("T6", ["c2"], 30, 0), sq("T2", ["b1", "c1"], 0, 0)];
  const r = rebalanceTick({ squads, reserve: [], state, tick: 11 });
  const back = r.shifts.find((x) => x.unit === "c1" && x.toSquad === "T6");
  ok(back === undefined, "c1 did not return to T6");
});

check("max shifts per tick caps reshuffling", () => {
  const squads = [sq("T1", ["a"], 40, 0), sq("T2", ["b"], 40, 0), sq("T3", ["c"], 40, 0), sq("T4", ["d"], 40, 0), sq("T5", ["e"], 40, 0), sq("T6", ["f"], 40, 0)];
  const r = rebalanceTick({ squads, reserve: ["W1", "W2", "W3", "W4", "W5", "W6", "W7"], state: st(), tick: 1, config: { maxShiftsPerTick: 2 } });
  eq(r.shifts.length, 2, "capped at 2");
});

check("ledger records every shift with tick, reason, from, to and count", () => {
  const squads = [sq("T2", ["b1"], 9, 0)];
  const r = rebalanceTick({ squads, reserve: ["W1"], state: st(), tick: 7 });
  eq(r.state.ledger.length, 1, "one ledger row");
  const e = r.state.ledger[0];
  eq(e.tick, 7, "tick"); eq(e.count, 1, "count"); eq(e.unit, "W1", "unit"); eq(e.toSquad, "T2", "to"); eq(e.seq, 1, "seq");
});

check("ledger is append-only across ticks", () => {
  const squads = [sq("T2", ["b1"], 9, 0)];
  const a = rebalanceTick({ squads, reserve: ["W1", "W2"], state: st(), tick: 1 });
  const b = rebalanceTick({ squads: a.squads, reserve: a.reserve, state: a.state, tick: 10 });
  eq(b.state.ledger.length, a.state.ledger.length + b.shifts.length, "prior rows kept");
  eq(b.state.ledger[0].seq, 1, "first row unchanged");
});

check("conservation: total units (squads plus reserve) are unchanged", () => {
  const squads = [sq("T1", ["a", "x"], 14, 0), sq("T2", ["b"], 25, 0), sq("T6", ["c", "d", "e"], 0, 0)];
  const reserve = ["W1", "W2", "W3"];
  const before = total(squads, reserve);
  const r = rebalanceTick({ squads, reserve, state: st(), tick: 5 });
  eq(total(r.squads, r.reserve), before, "no units created or lost");
});

check("inputs are not mutated", () => {
  const squads = [sq("T2", ["b1"], 9, 0), sq("T6", ["c1", "c2"], 0, 0)];
  const reserve = ["W1"];
  const snap = JSON.stringify({ squads, reserve });
  rebalanceTick({ squads, reserve, state: st(), tick: 1 });
  eq(JSON.stringify({ squads, reserve }), snap, "input unchanged");
});

check("balanced city produces no shifts", () => {
  const squads = [sq("T1", ["a", "b"], 2, 0), sq("T2", ["c", "d"], 2, 0), sq("T6", ["e", "f"], 2, 0)];
  const r = rebalanceTick({ squads, reserve: ["W1"], state: st(), tick: 1 });
  eq(r.shifts.length, 0, "no shifts when load is in range");
  eq(r.reserve.length, 1, "reserve untouched");
});

check("deterministic: same input gives the same output", () => {
  const squads = [sq("T1", ["a"], 9, 0), sq("T2", ["b"], 9, 0)];
  const a = rebalanceTick({ squads, reserve: ["W1", "W2"], state: st(), tick: 3 });
  const b = rebalanceTick({ squads, reserve: ["W1", "W2"], state: st(), tick: 3 });
  eq(JSON.stringify(a.shifts), JSON.stringify(b.shifts), "same shifts");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "WORKFORCE REBALANCE TESTS PASSED (" + results.length + ")" : "WORKFORCE REBALANCE TESTS FAILED: " + failed);
