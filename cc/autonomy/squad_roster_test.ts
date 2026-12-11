// Tests for the squad roster. Run: js-exec /workspace/user/cc/autonomy/squad_roster_test.ts
import { readFileSync } from "fs";
import { ROSTER_SQUADS, rosterMap, membersFor } from "./squad_roster.ts";
const results: string[] = []; let failed = 0;
function check(name: string, cond: boolean, detail = "") { if (cond) results.push("PASS " + name); else { failed++; results.push("FAIL " + name + " " + detail); } }

const map = rosterMap();
const all: string[] = [];
for (const s of ROSTER_SQUADS) all.push(...map[s]);
check("five design squads configured", ROSTER_SQUADS.length === 5);
check("each squad has 140 members", ROSTER_SQUADS.every((s) => map[s].length === 140), JSON.stringify(ROSTER_SQUADS.map((s) => map[s].length)));
check("total pool is 700", all.length === 700, "got " + all.length);
check("no member appears in two squads", new Set(all).size === all.length);
check("citizens cover CIT-001..CIT-200 exactly", all.filter((x) => x.startsWith("CIT-")).length === 200);
check("WRK units cover WRK-0001..WRK-0500 exactly", all.filter((x) => x.startsWith("WRK-")).length === 500);
check("deterministic: same input same output", JSON.stringify(membersFor(2)) === JSON.stringify(membersFor(2)));
check("member id format is correct", membersFor(0)[0] === "CIT-001" && membersFor(0)[40] === "WRK-0001" && membersFor(4).slice(-1)[0] === "WRK-0500");
const wrkFile = JSON.parse(readFileSync("/workspace/user/cc/city/workforce_roster_500.json", "utf8"));
const wrkIds = new Set(wrkFile.units.map((u: { id: string }) => u.id));
check("every WRK id in the roster exists in workforce_roster_500.json", all.filter((x) => x.startsWith("WRK-")).every((x) => wrkIds.has(x)));
for (const r of results) console.log(r);
console.log(failed === 0 ? "SQUAD ROSTER TESTS PASSED (" + results.length + ")" : "SQUAD ROSTER TESTS FAILED: " + failed);
