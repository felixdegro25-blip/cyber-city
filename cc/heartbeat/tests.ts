// Heartbeat test suite: lock handling, scheduled cadence, snapshot export, recovery. Uses a temp directory, never the live state.
// Run: js-exec /workspace/user/cc/heartbeat/tests.ts
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "fs";
import { acquire, release, isHeld, readLock } from "./lock.ts";
import { slotStart, slotTickId, shouldRun, msUntilNextSlot, SLOT_MS } from "./schedule.ts";
import { publishSnapshot } from "./snapshot.ts";
import { runHeartbeatOnce, TimeoutError, type Paths } from "./runner.ts";
import { runGuarded, requestStop } from "./main.ts";
import { seedSquad } from "../state/seed.ts";
import { saveState, loadState } from "../state/store.ts";
import * as Q from "../queue/queue.ts";
import { buildCitizenRoster } from "../supervisor.ts";
import { createCity } from "../city/engine.ts";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}

const T = "/tmp/cc_heartbeat_tests";
rmSync(T, { recursive: true, force: true });
mkdirSync(T, { recursive: true });

// ---------- lock
const LK = T + "/lock";
const T0 = Date.parse("2026-12-09T15:00:00Z");
check("first acquire succeeds", acquire(LK, 111, T0, 60000));
check("second acquire is refused while held", !acquire(LK, 222, T0 + 1000, 60000));
check("lock records owner pid", readLock(LK)!.pid === 111);
check("isHeld true while fresh", isHeld(LK, T0 + 1000, 60000));
mkdirSync(LK, { recursive: true });
writeFileSync(LK + "/owner.json", JSON.stringify({ pid: 999, startedAt: Date.now() - 3600000 }));
check("stale lock from a crashed run is taken over", acquire(LK, 333, T0, 60000) && readLock(LK)!.pid === 333);
release(LK);
check("release frees the lock", !existsSync(LK));
check("acquire works again after release", acquire(LK, 444, T0, 60000));
release(LK);

// ---------- cadence
check("slot start floors to 15 minutes", slotStart(Date.parse("2026-12-09T15:07:31Z")) === Date.parse("2026-12-09T15:00:00Z"));
check("slot tick id is stable", slotTickId(T0) === "hb-2026-12-09T15:00:00.000Z");
check("runs when never ticked", shouldRun(T0, null));
check("does not run twice in the same slot", !shouldRun(T0 + 60000, slotStart(T0)));
check("runs in the next slot", shouldRun(T0 + SLOT_MS, slotStart(T0)));
check("catches up across a missed slot", shouldRun(T0 + 3 * SLOT_MS, slotStart(T0)));
check("msUntilNextSlot is within one slot", msUntilNextSlot(T0 + 60000) === SLOT_MS - 60000);
check("cadence over one hour: 4 slots", (() => {
  let last: number | null = null, ticks = 0;
  for (let m = 0; m < 60; m++) { const now = T0 + m * 60000; if (shouldRun(now, last)) { ticks++; last = slotStart(now); } }
  return ticks === 4;
})());

// ---------- snapshot export
const SNAP = T + "/live.json";
publishSnapshot(SNAP, JSON.stringify({ tick: 1 }));
check("snapshot published as valid JSON", JSON.parse(readFileSync(SNAP, "utf8")).tick === 1);
check("snapshot leaves no temp file", !existsSync(SNAP + ".tmp"));
let threw = false; try { publishSnapshot(SNAP, "{not json"); } catch (e) { threw = true; }
check("invalid snapshot is refused", threw);
check("invalid snapshot does not overwrite the last good one", JSON.parse(readFileSync(SNAP, "utf8")).tick === 1);

// ---------- runner, end to end on temp files
function freshPaths(name: string): Paths {
  const d = T + "/" + name;
  mkdirSync(d, { recursive: true });
  const city = d + "/city.json";
  const queue = d + "/queue.json";
  saveState(city, seedSquad());
  Q.saveQueue(queue, Q.emptyQueue());
  return { city, queue, snapshot: d + "/live.json", cursor: d + "/cursor.json", civic: d + "/civic.json" };
}

const p1 = freshPaths("run1");
const far = Date.now() + 3600000;
const r1 = runHeartbeatOnce(p1, { now: T0, deadlineMs: far });
check("first slot ticks", r1.ran && r1.reason === "ticked", r1.reason);
check("snapshot published by the run", r1.snapshotPublished && existsSync(p1.snapshot));
check("snapshot has tick and generatedAt", (() => { const s = JSON.parse(readFileSync(p1.snapshot, "utf8")); return typeof s.tick === "number" && typeof s.generatedAt === "string"; })());
const s1 = loadState(p1.city);
check("city advanced one tick", s1.tick === 1, "tick=" + s1.tick);
check("city records the slot tick id", s1.lastTickId === slotTickId(slotStart(T0)));
check("heartbeat event logged", s1.events.some((e) => e.kind === "HEARTBEAT"));

const r2 = runHeartbeatOnce(p1, { now: T0 + 60000, deadlineMs: far });
check("second run in same slot is a no-op", !r2.ran && r2.reason === "already ticked this slot");
check("no-op leaves city tick unchanged", loadState(p1.city).tick === 1);

const r3 = runHeartbeatOnce(p1, { now: T0 + SLOT_MS, deadlineMs: far });
check("next slot ticks", r3.ran && loadState(p1.city).tick === 2, "tick=" + loadState(p1.city).tick);

// ---------- recovery
// (a) crash after the city save but before the cursor: replay must not double tick.
const p2 = freshPaths("crash");
runHeartbeatOnce(p2, { now: T0, deadlineMs: far });
rmSync(p2.cursor);                          // simulate losing the cursor write
const replay = runHeartbeatOnce(p2, { now: T0 + 60000, deadlineMs: far });
check("replay after lost cursor does not double tick", !replay.ran && loadState(p2.city).tick === 1, "tick=" + loadState(p2.city).tick);
check("replay restores the cursor", existsSync(p2.cursor));

// (b) corrupt city file: run fails cleanly, no cursor advance, no partial write.
const p3 = freshPaths("corrupt");
writeFileSync(p3.city, "{broken");
let corruptErr = false; try { runHeartbeatOnce(p3, { now: T0, deadlineMs: far }); } catch (e) { corruptErr = true; }
check("corrupt city state fails loudly", corruptErr);
check("failed run does not advance the cursor", !existsSync(p3.cursor));

// (c) stale temp files from a crashed write do not block the next run
const p4 = freshPaths("tmpfiles");
writeFileSync(p4.city + ".tmp", "partial junk");
const r4 = runHeartbeatOnce(p4, { now: T0, deadlineMs: far });
check("leftover temp file does not block the run", r4.ran);

// ---------- timeout and shutdown
const p5 = freshPaths("timeout");
let to = false; try { runHeartbeatOnce(p5, { now: T0, deadlineMs: Date.now() - 1 }); } catch (e) { to = e instanceof TimeoutError; }
check("past deadline raises TimeoutError", to);
check("timed out run does not advance the cursor", !existsSync(p5.cursor));
check("timed out run leaves the city unchanged", loadState(p5.city).tick === 0);

const p6 = freshPaths("stop");
let stopped = false; try { runHeartbeatOnce(p6, { now: T0, deadlineMs: far, shouldStop: () => true }); } catch (e) { stopped = e instanceof TimeoutError; }
check("stop request halts the run before any step", stopped && loadState(p6.city).tick === 0);

// ---------- guarded entry point
const p7 = freshPaths("guarded");
const LK2 = T + "/guard.lock";
const g1 = runGuarded(T0, 77, p7, LK2);
check("guarded run ticks and releases the lock", g1.ok && g1.result!.ran && !existsSync(LK2));
acquire(LK2, 88, Date.now(), 600000);
const g2 = runGuarded(T0 + 2 * SLOT_MS, 99, p7, LK2);
check("guarded run refuses when another heartbeat holds the lock", !g2.ok && g2.error!.indexOf("lock") !== -1);
release(LK2);
const p8 = freshPaths("guarded-err");
writeFileSync(p8.city, "{broken");
const g3 = runGuarded(T0, 55, p8, T + "/guard3.lock");
check("guarded run releases the lock even on error", !g3.ok && !existsSync(T + "/guard3.lock"));

console.log("heartbeat: " + pass + " passed, " + fail + " failed");
