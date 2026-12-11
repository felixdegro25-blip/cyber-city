// Tests for the event queue. Run: js-exec /workspace/user/cc/events/event_queue_test.ts
import { emptyQueue, push, drain, shouldDispatchNow, MAX_QUEUE } from "./event_queue.ts";
const results: string[] = []; let failed = 0;
function check(name: string, fn: () => void) { try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
function eq<T>(a: T, b: T, m: string) { if (a !== b) throw new Error(m + " expected " + String(b) + " got " + String(a)); }
check("empty queue does not dispatch", () => eq(shouldDispatchNow(emptyQueue()), false, "dispatch"));
check("TASK_DONE triggers immediate dispatch", () => eq(shouldDispatchNow(push(emptyQueue(), { kind: "TASK_DONE", key: "P1-01", tick: 4 })), true, "dispatch"));
check("TASK_CLAIMED alone waits for cron", () => eq(shouldDispatchNow(push(emptyQueue(), { kind: "TASK_CLAIMED", key: "P1-01", tick: 4 })), false, "dispatch"));
check("duplicate pending event is ignored", () => { const q = push(push(emptyQueue(), { kind: "TASK_DONE", key: "A", tick: 1 }), { kind: "TASK_DONE", key: "A", tick: 2 }); eq(q.items.length, 1, "len"); });
check("same key different kind is kept", () => { const q = push(push(emptyQueue(), { kind: "TASK_DONE", key: "A", tick: 1 }), { kind: "TASK_BLOCKED", key: "A", tick: 2 }); eq(q.items.length, 2, "len"); });
check("queue is bounded and counts drops", () => { let q = emptyQueue(); for (let i = 0; i < MAX_QUEUE + 5; i++) q = push(q, { kind: "ERROR_RECORDED", key: "e" + i, tick: i }); eq(q.items.length, MAX_QUEUE, "len"); eq(q.dropped, 5, "dropped"); eq(q.items[0].key, "e5", "oldest kept"); });
check("drain returns arrival order and empties the queue", () => { let q = push(emptyQueue(), { kind: "TASK_DONE", key: "A", tick: 1 }); q = push(q, { kind: "INCIDENT_OPENED", key: "B", tick: 2 }); const d = drain(q); eq(d.events.map((e) => e.key).join(","), "A,B", "order"); eq(d.queue.items.length, 0, "empty"); });
check("input is not mutated", () => { const q = push(emptyQueue(), { kind: "TASK_DONE", key: "A", tick: 1 }); const before = q.items.length; push(q, { kind: "TASK_DONE", key: "B", tick: 2 }); eq(q.items.length, before, "mutated"); });
results.forEach((r) => console.log(r));
console.log(failed === 0 ? "EVENT QUEUE TESTS PASSED (" + results.length + ")" : "EVENT QUEUE TESTS FAILED: " + failed);
if (failed > 0) throw new Error("event queue tests failed: " + failed);

// Real-time dispatch tests. Run: js-exec /workspace/user/cc/events/event_queue_test.ts
import { recordCompletion, dispatchCompletions } from "./event_queue.ts";
const r2: string[] = []; let f2 = 0;
function c2(name: string, fn: () => void) { try { fn(); r2.push("PASS " + name); } catch (e) { f2++; r2.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); } }
c2("a task completion triggers an immediate run without waiting for cron", () => {
  const q = recordCompletion(emptyQueue(), "T-9", 4);
  const d = dispatchCompletions(q);
  eq(d.run, true, "run flag");
  eq(d.batch.length, 1, "batch size");
  eq(d.batch[0].key, "T-9", "batch key");
  eq(d.queue.items.length, 0, "queue drained");
});
c2("an empty queue does not dispatch", () => {
  eq(dispatchCompletions(emptyQueue()).run, false, "run flag");
});
c2("completions are deduplicated per task id", () => {
  const q = recordCompletion(recordCompletion(emptyQueue(), "T-9", 4), "T-9", 5);
  eq(q.items.length, 1, "pending count");
});
c2("dispatch does not mutate its input queue", () => {
  const q = recordCompletion(emptyQueue(), "T-1", 1);
  const before = JSON.stringify(q);
  dispatchCompletions(q);
  eq(JSON.stringify(q), before, "input changed");
});
for (const r of r2) console.log(r);
console.log(f2 === 0 ? "EVENT DISPATCH TESTS PASSED (" + r2.length + ")" : "EVENT DISPATCH TESTS FAILED: " + f2);
