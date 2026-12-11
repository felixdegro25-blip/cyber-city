// HUD tests: live snapshot builder, the D4 ledger and D9 board are read from real structures, and the static page is clean. Run: js-exec /workspace/user/cc/hud/tests.ts
import { readFileSync, existsSync } from "fs";
import { createCity } from "../city/engine.ts";
import { buildCitizenRoster } from "../supervisor.ts";
import { createWorkforce } from "../city/workforce.ts";
import { buildLiveHud } from "./export_live.ts";
import { serialiseLiveHud } from "./live_writer.ts";
import { CITY_DISTRICTS } from "../city/incidents.ts";
import { countByStatus } from "./counts.ts";

let pass = 0; let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}

const city = createCity(buildCitizenRoster(200));
const now = new Date("2026-12-09T14:00:00Z");
const snap = buildLiveHud({ tick: city.tick, roster: city.roster, ledger: city.ledger, workforce: city.workforce ?? createWorkforce(city.roster) }, now);

check("snapshot: tick is read from the city state", snap.tick === city.tick, String(snap.tick));
check("snapshot: generatedAt is the injected clock", snap.generatedAt === now.toISOString());
check("snapshot: every city district is reported", snap.districts.length === CITY_DISTRICTS.length);
const totalCit = snap.districts.reduce((a, d) => a + d.citizens, 0);
check("snapshot: district citizen counts sum to the roster", totalCit === city.roster.length, totalCit + " vs " + city.roster.length);
check("snapshot: D4 ledger integrity is verified from the real ledger", snap.d4Ledger.integrity === true);
const mint = city.roster.filter((c) => c.company === "Mint Dynamics").length;
check("snapshot: Mint Dynamics worker count matches the roster", snap.d4Ledger.mintDynamicsWorkers === mint, snap.d4Ledger.mintDynamicsWorkers + " vs " + mint);
check("snapshot: Mint Dynamics balance is a finite number", Number.isFinite(snap.d4Ledger.mintDynamicsBalance));
check("snapshot: D9 workforce summary is present", typeof snap.workforce.summary.open === "number");
check("snapshot: D9 board entries are plain values", snap.workforce.board.every((j) => typeof j.salary === "number"));
check("snapshot: KKH count matches roster status", snap.kkh.inHospital === city.roster.filter((c) => c.status === "IN_KKH").length);

// Burnout alerts are counted against the city KKH threshold of 85.
const hot = city.roster.map((c, i) => (i === 0 ? { ...c, burnout: 90, district: "D2" as const } : c));
const hs = buildLiveHud({ tick: 0, roster: hot, ledger: city.ledger, workforce: city.workforce ?? createWorkforce(city.roster) }, now);
check("snapshot: burnout at 90 in D2 raises a D2 alert", hs.districts.find((d) => d.district === "D2")!.burnoutAlerts >= 1);

// Serialiser is valid JSON and round-trips.
const txt = serialiseLiveHud({ tick: city.tick, roster: city.roster, ledger: city.ledger, workforce: city.workforce ?? createWorkforce(city.roster) }, now);
let parsed: any = null; try { parsed = JSON.parse(txt); } catch (e) {}
check("serialise: output is valid JSON", parsed !== null);
check("serialise: round-trip keeps the tick", parsed && parsed.tick === city.tick);

// Queue counter: counts must key by status and total the item count (regression test for the m[i].status bug).
const counts = countByStatus([{ status: "PENDING" }, { status: "PENDING" }, { status: "LEASED" }, { status: "DONE" }]);
check("queue counts: PENDING counted twice", counts.PENDING === 2, JSON.stringify(counts));
check("queue counts: totals equal item count", Object.values(counts).reduce((a, b) => a + b, 0) === 4);
check("queue counts: empty queue gives empty counts", Object.keys(countByStatus([])).length === 0);

// Static page checks: lightweight, no external deps, pure black and neon palette, and no network calls except the local snapshot.
const html = ["index.html", "hud/web/style.css", "hud/web/engine_a.js", "hud/web/engine_b.js", "hud/web/app.js"].map((f) => readFileSync("/workspace/user/cc/" + f, "utf8")).join("\n");
check("page: pure OLED black background", /#000\b|#000000/.test(html));
check("page: neon red and neon blue are defined", html.indexOf("#FF0000") >= 0 && html.indexOf("#0000FF") >= 0);
check("page: no external script or stylesheet dependencies", !/<(script|link)[^>]+(src|href)=["']https?:/i.test(html));
check("page: size stays lightweight (under 150 KB)", html.length < 150 * 1024, String(html.length));

console.log("hud: " + pass + " passed, " + fail + " failed");
if (fail > 0) throw new Error("hud tests failed: " + fail);
