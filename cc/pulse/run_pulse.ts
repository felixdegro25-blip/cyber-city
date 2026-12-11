// Cyber-City pulse intake: 260 filers (200 citizens + 60 teachers), simulated 2-minute window, petitions processed, report compiled. Deterministic.
import { buildCitizenRoster, buildTeacherRoster } from "../supervisor.ts";
import { filePetition, advancePetition, petitionsByFilerType, type Petition } from "../city/petitions.ts";
import { stableHash } from "../city/common.ts";

const DISTRICTS = ["D1","D2","D3","D4","D5","D6","D7","D8","D9"] as const;
const DNAME: Record<string,string> = { D1:"Governance", D2:"KKH Hospital", D3:"Nexus Campus", D4:"Monetization", D5:"Leisure and Telemetry", D6:"Police and Justice", D7:"Military", D8:"Update (patch)", D9:"Labor market" };
const TYPES = ["WISH","EXTENSION","IMPROVEMENT","TACTICAL_UPGRADE"] as const;
const BANK: Record<string, { subject: string; body: string }[]> = {
  D1: [{ subject: "Clearer WWW visa TTL bounds", body: "Publish the TTL bounds for WWW clearances so citizens know how long an exit visa lasts." }, { subject: "Parliament seat for citizens", body: "Give citizen representatives a seat in the parliament session." }],
  D2: [{ subject: "More KKH beds at peak hours", body: "Add capacity at the KKH for shift-change burnout spikes." }, { subject: "Faster burnout check-in", body: "Shorten the time between a burnout flag and KKH admission." }],
  D3: [{ subject: "Smaller teaching batches", body: "Reduce batch size so each teacher can support every trainee." }, { subject: "Teacher exam feedback", body: "Share per-module exam feedback with teachers after each audit." }],
  D4: [{ subject: "Fair credit tax on monetization", body: "Review the 12 percent tax rate for D4 monetization income." }, { subject: "Stripe payout visibility", body: "Show the payout status of monetized work in the HUD." }],
  D5: [{ subject: "RailCore telemetry dashboard", body: "Add a live telemetry view for RailCore lines in D5." }, { subject: "Simulator access for leisure", body: "Let off-duty citizens use the simulator during leisure ticks." }],
  D6: [{ subject: "Curfew appeal process", body: "Allow citizens to appeal a curfew offence before a fine is applied." }, { subject: "Probation length review", body: "Review the 24-tick probation length for minor offences." }],
  D7: [{ subject: "Military audit reasons", body: "Require a written mission basis for every military audit denial." }, { subject: "Border gate transparency", body: "Publish the open and secured gate status to all districts." }],
  D8: [{ subject: "Patch rollback option", body: "Allow an agent patch to be rolled back by the patched agent's lead." }, { subject: "Faster patch review", body: "Shorten the patch review cycle for urgent fixes." }],
  D9: [{ subject: "Shift wage for night shift", body: "Raise the Shift C wage above 150 CCC for the night workforce." }, { subject: "Workforce retraining", body: "Fund retraining for citizens whose roles are automated." }],
};
const EXTRA = ["Keep this in the next session.", "Please confirm the timeline.", "This affects my daily routine.", "I would like a written answer."];
const PRIORITIES = ["HIGH","MEDIUM","LOW"] as const;
const WINDOW_SECONDS = 120;

const roster = [
  ...buildCitizenRoster(200).map((c) => ({ id: c.id, type: "citizen" as const, district: c.district, teacher: false })),
  ...buildTeacherRoster(60).map((t) => ({ id: t.id, type: "teacher" as const, district: "D3", teacher: true })),
];

let list: Petition[] = [];
const errors: string[] = [];
roster.forEach((f, i) => {
  const h = stableHash(f.id);
  const d = f.teacher ? (h % 2 === 0 ? "D3" : DISTRICTS[(h >>> 3) % 9]) : DISTRICTS[(h >>> 3) % 9];
  const bank = BANK[d];
  const item = bank[h % bank.length];
  const type = TYPES[(h >>> 5) % TYPES.length];
  const body = `[${type}] ${item.body} ${EXTRA[(h >>> 7) % EXTRA.length]}`;
  const target = d === "D1" ? "D1_GOVERNANCE" : "FELIX";
  const offsetSec = Math.floor((i * WINDOW_SECONDS) / roster.length);
  try {
    list = filePetition(list, { citizenId: f.id, filerType: f.type, district: d as any, target, subject: item.subject, body, filedTick: offsetSec });
  } catch (e) { errors.push(f.id + ": " + (e as Error).message); }
});

// Session cycle: every petition moves FILED -> UNDER_REVIEW, then ANSWERED is left for APEX-00.
list = list.map((p) => p);
for (const p of list) list = advancePetition(list, p.id, "UNDER_REVIEW");

function priorityOf(p: Petition): typeof PRIORITIES[number] {
  if (/Shift C|burnout|KKH|curfew|military|audit|retrain/i.test(p.subject + p.body)) return "HIGH";
  if (p.body.includes("[TACTICAL_UPGRADE]") || p.body.includes("[IMPROVEMENT]")) return "MEDIUM";
  return "LOW";
}

const byD: Record<string, Record<string, Petition[]>> = {};
for (const p of list) {
  const pr = priorityOf(p);
  byD[p.district] ??= { HIGH: [], MEDIUM: [], LOW: [] };
  byD[p.district][pr].push(p);
}

const out: string[] = [];
out.push("CYBER-CITY PULSE REPORT (SIMULATED INTAKE)");
out.push("Note: responses are deterministically generated from the roster, not real citizen or teacher input. Intake window: " + WINDOW_SECONDS + " seconds.");
out.push("Filers: " + roster.length + " (citizens " + petitionsByFilerType(list, "citizen").length + ", teachers " + petitionsByFilerType(list, "teacher").length + ")");
out.push("Petitions filed: " + list.length + ", errors: " + errors.length);
out.push("Status after session cycle: " + list.filter((p) => p.status === "UNDER_REVIEW").length + " UNDER_REVIEW");
out.push("");
for (const d of DISTRICTS) {
  const g = byD[d];
  const total = g ? g.HIGH.length + g.MEDIUM.length + g.LOW.length : 0;
  out.push(`${d} ${DNAME[d]}: ${total} petitions`);
  if (!g) continue;
  for (const pr of PRIORITIES) {
    const items = g[pr];
    if (items.length === 0) continue;
    const subs: Record<string, number> = {};
    for (const p of items) subs[p.subject] = (subs[p.subject] ?? 0) + 1;
    out.push(`  ${pr} (${items.length}): ` + Object.entries(subs).map(([s, n]) => `${s} x${n}`).join("; "));
  }
}
console.log(out.join("\n"));
export { list };
