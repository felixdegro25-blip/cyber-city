// Tests for the internal error monitor. Run: js-exec /workspace/user/cc/monitor/error_monitor_test.ts
import { emptyMonitor, capture, parseStack, fingerprint, analyse } from "./error_monitor.ts";
const results: string[] = []; let failed = 0;
function check(name: string, fn: () => void) { try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }
check("parseStack reads V8 style frames", () => { const f = parseStack("Error: x\n    at foo (/a/b.ts:10:5)\n    at /c/d.ts:3:1"); eq(f.length, 2, "count"); eq(f[0].fn, "foo", "fn"); eq(f[0].line, 10, "line"); eq(f[1].fn, "<anonymous>", "anon"); });
check("parseStack tolerates undefined and junk", () => { eq(parseStack(undefined).length, 0, "undef"); eq(parseStack("no frames here").length, 0, "junk"); });
check("fingerprint ignores digits in the message", () => { const f = [{ fn: "a", file: "x.ts", line: 1 }]; eq(fingerprint("E", "tick 12 failed", f), fingerprint("E", "tick 99 failed", f), "fp"); });
check("capture records a new error", () => { const r = capture(emptyMonitor(), new Error("boom"), { tick: 3, module: "heal" }); eq(r.state.total, 1, "total"); eq(r.event.count, 1, "count"); eq(r.event.module, "heal", "module"); });
check("repeat of the same error increments count, not groups", () => { let s = emptyMonitor(); const mk = () => { const e = new Error("same"); e.stack = "Error: same\n    at f (/x.ts:1:1)"; return e; }; s = capture(s, mk(), { tick: 1, module: "m" }).state; s = capture(s, mk(), { tick: 2, module: "m" }).state; eq(Object.keys(s.groups).length, 1, "groups"); eq(s.total, 2, "total"); eq(Object.values(s.groups)[0].count, 2, "count"); });
check("non-Error throwables are captured", () => { const r = capture(emptyMonitor(), "plain string", { tick: 1, module: "m" }); eq(r.event.message, "plain string", "message"); });
check("analyse ranks modules and flags recurring groups", () => { let s = emptyMonitor(); for (let i = 0; i < 3; i++) s = capture(s, new Error("rep"), { tick: i, module: "heal" }).state; s = capture(s, new Error("one"), { tick: 9, module: "assign" }).state; const a = analyse(s); eq(a.topModules[0].module, "heal", "top"); eq(a.recurring.length, 1, "recurring"); });
check("input state is not mutated", () => { const s = emptyMonitor(); capture(s, new Error("x"), { tick: 1, module: "m" }); eq(s.total, 0, "mutated"); });
results.forEach((r) => console.log(r));
console.log(failed === 0 ? "ERROR MONITOR TESTS PASSED (" + results.length + ")" : "ERROR MONITOR TESTS FAILED: " + failed);
if (failed > 0) throw new Error("error monitor tests failed: " + failed);
