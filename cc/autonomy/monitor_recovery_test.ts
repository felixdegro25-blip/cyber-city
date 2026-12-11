// Tests for monitor-driven runtime recovery. Run: js-exec /workspace/user/cc/autonomy/monitor_recovery_test.ts
import { recoverFromMonitor, emptyHealState, RUNTIME_RECOVERY_MIN_COUNT } from "./self_heal.ts";
import { emptyMonitor, capture } from "../monitor/error_monitor.ts";
const results: string[] = []; let failed = 0;
function check(name: string, fn: () => void) { try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }

function monitorWith(times: number) {
  let m = emptyMonitor();
  for (let i = 0; i < times; i++) m = capture(m, new TypeError("boom " + i), { tick: i, module: "task_auto_assign" }).state;
  return m;
}
check("a recurring fingerprint creates one RUNTIME_RECOVERY incident", () => {
  const r = recoverFromMonitor({ heal: emptyHealState(), monitor: monitorWith(RUNTIME_RECOVERY_MIN_COUNT), tick: 9 });
  eq(r.newIncidents.length, 1, "incidents");
  eq(r.newIncidents[0].action, "RUNTIME_RECOVERY", "action");
});
check("a one-off error does not trigger recovery", () => {
  const r = recoverFromMonitor({ heal: emptyHealState(), monitor: monitorWith(1), tick: 9 });
  eq(r.newIncidents.length, 0, "incidents");
});
check("the same fingerprint is not reported twice", () => {
  const first = recoverFromMonitor({ heal: emptyHealState(), monitor: monitorWith(4), tick: 9 });
  const second = recoverFromMonitor({ heal: first.heal, monitor: monitorWith(5), tick: 10 });
  eq(second.newIncidents.length, 0, "repeat incidents");
});
check("recovery does not mutate the heal state input", () => {
  const h = emptyHealState();
  const before = JSON.stringify(h);
  recoverFromMonitor({ heal: h, monitor: monitorWith(3), tick: 9 });
  eq(JSON.stringify(h), before, "heal state changed");
});
for (const r of results) console.log(r);
console.log(failed === 0 ? "MONITOR RECOVERY TESTS PASSED (" + results.length + ")" : "MONITOR RECOVERY TESTS FAILED: " + failed);
