// Tests for the district chair hook. Run: js-exec /workspace/user/cc/districts/chair_hook_test.ts
import { registerDistrict, missingChairs, repairChairs, chairIdFor, type RegistryState } from "./chair_hook.ts";
import { PARLIAMENT_ROSTER, DISTRICT_CHAIRS } from "../supervisor.ts";

const results: string[] = [];
let failed = 0;
function check(name: string, fn: () => void) {
  try { fn(); results.push("PASS " + name); } catch (e) { failed++; results.push("FAIL " + name + ": " + (e instanceof Error ? e.message : String(e))); }
}
function eq<T>(a: T, b: T, msg: string) { if (a !== b) throw new Error(msg + " expected " + String(b) + " got " + String(a)); }

// Base state: the three existing chairs, as the ratified roster has them.
const base: RegistryState = {
  districts: DISTRICT_CHAIRS.map((c) => ({ code: c.district, chairName: c.name })),
  roster: PARLIAMENT_ROSTER.slice(),
};
const seatsBefore = base.roster.length;

check("base roster has 41 seats and 3 chairs", () => {
  eq(seatsBefore, 41, "seat count");
  eq(base.roster.filter((m) => m.rank === "Vorstand").length, 3, "chair count");
});

check("adding D10 provisions one Vorstand and increments seats to 42", () => {
  const s = registerDistrict(base, "D10", "Lyra-10");
  eq(s.roster.length, seatsBefore + 1, "seat count after D10");
  const seat = s.roster.find((m) => m.district === "D10");
  if (!seat) throw new Error("no seat for D10");
  eq(seat.rank, "Vorstand", "rank");
  eq(seat.kind, "LEADER", "kind");
  eq(seat.name, "Lyra-10", "name");
  eq(seat.faction, null, "faction");
  eq(s.districts.length, base.districts.length + 1, "district count");
});

check("new chair id is derived and unique", () => {
  eq(chairIdFor("D10"), "vs-10", "id for D10");
  eq(chairIdFor("D7"), "vs-07", "id for D7 matches ratified seat");
  const s = registerDistrict(base, "D10", "Lyra-10");
  eq(new Set(s.roster.map((m) => m.id)).size, s.roster.length, "unique ids");
});

check("registering the same district twice adds no second seat", () => {
  const once = registerDistrict(base, "D10", "Lyra-10");
  const twice = registerDistrict(once, "D10", "Lyra-10");
  eq(twice.roster.length, once.roster.length, "seat count stays");
  eq(twice.roster.filter((m) => m.district === "D10").length, 1, "one seat for D10");
});

check("existing D7, D8, D9 seats are not duplicated by registering them", () => {
  const s = registerDistrict(base, "D8", "Vex-08");
  eq(s.roster.length, seatsBefore, "no change for an existing chair district");
  eq(s.roster.filter((m) => m.district === "D8").length, 1, "one seat for D8");
});

check("invalid district code is rejected and state is untouched", () => {
  let threw = false;
  try { registerDistrict(base, "X1", "Nobody"); } catch { threw = true; }
  if (!threw) throw new Error("invalid code accepted");
  eq(base.roster.length, seatsBefore, "base untouched");
});

check("blank chair name is rejected", () => {
  let threw = false;
  try { registerDistrict(base, "D11", "   "); } catch { threw = true; }
  if (!threw) throw new Error("blank name accepted");
});

check("input state is not mutated", () => {
  const before = base.roster.length;
  registerDistrict(base, "D12", "Sol-12");
  eq(base.roster.length, before, "base roster length");
  eq(base.districts.length, 3, "base district count");
});

check("missingChairs finds a registered district with no seat, and repairChairs restores exactly one", () => {
  const broken: RegistryState = { districts: [{ code: "D13", chairName: "Ren-13" }], roster: PARLIAMENT_ROSTER.slice() };
  eq(missingChairs(broken).join(","), "D13", "missing D13");
  const fixed = repairChairs(broken);
  eq(missingChairs(fixed).length, 0, "none missing after repair");
  eq(fixed.roster.filter((m) => m.district === "D13").length, 1, "one D13 seat");
  eq(repairChairs(fixed).roster.length, fixed.roster.length, "repair is idempotent");
});

for (const r of results) console.log(r);
console.log(failed === 0 ? "DISTRICT CHAIR TESTS PASSED (" + results.length + ")" : "DISTRICT CHAIR TESTS FAILED: " + failed);
