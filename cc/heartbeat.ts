// Heartbeat ticker (every 30 minutes, Europe/Berlin; the cron trigger e0741afa-431b-4bc8-89c1-ff77d8608d27 is */30 * * * * because the free plan allows at most one cron run per 30 minutes): runs one tick of city/engine.ts and persists city state between runs, including the D9 workforce and the autonomy modules (self-heal, workforce rebalance, task auto-assign, squad quorum).
import { readState, writeState } from "/poke/automation-runtime.ts";
import { buildCitizenRoster, type Citizen } from "./supervisor.ts";
import { createCity, tick, type CityState } from "./city/engine.ts";
import type { Ledger } from "./city/economy.ts";
import type { Incident } from "./city/incidents.ts";
import { createWorkforce, type WorkforceState } from "./city/workforce.ts";
import { serialiseLiveHud } from "./hud/live_writer.ts";
import { boardTick, type Squad } from "./board/heartbeat_hook.ts";
import { loadSeed } from "./board/load_seed.ts";
import { emptyBoard, type BoardState } from "./board/bulletin_board.ts";
import { BOARD_SEED } from "./board/seed_data.ts";
import { resolveBoard } from "./board/heartbeat_migrate.ts";
import { healTick, emptyHealState, type HealState, type SquadRoster } from "./autonomy/self_heal.ts";
import type { Category } from "./board/bulletin_board.ts";
import { rebalanceTick, emptyRebalanceState, type RebalanceState, type SquadLoad } from "./autonomy/workforce_rebalance.ts";
import { autoAssign, emptyAssignState, type AssignState, type SquadSpec } from "./autonomy/task_auto_assign.ts";
import { membersFor, ROSTER_SQUADS } from "./autonomy/squad_roster.ts";
import { emptyAcademy, type AcademyState } from "./city/academy_exam.ts";
import { recoverFromMonitor } from "./autonomy/self_heal.ts";
import { runExams } from "./city/academy_run.ts";
import { qualifyTrader, TRADING_CATEGORY } from "./trading/mercator_academy.ts";
import { quorumTick, emptyQuorumState, type QuorumState, type Voter } from "./autonomy/squad_quorum.ts";
import { push as pushEvent, shouldDispatchNow, emptyQueue, type EventQueue } from "./events/event_queue.ts";
import { capture as captureError, emptyMonitor, analyse as analyseErrors, type MonitorState } from "./monitor/error_monitor.ts";

type AutonomyState = { heal: HealState; rebalance: RebalanceState; assign: AssignState; quorum: QuorumState };
// Event queue and error monitor state. Optional in the saved state, so existing saves load unchanged.
type OpsState = { events: EventQueue; monitor: MonitorState; immediateDispatch: boolean };
type HeartState = { [key: string]: unknown; tick: number; roster: Citizen[]; ledger: Ledger; incidents: Incident[]; workforce: WorkforceState; board?: BoardState; autonomy?: AutonomyState; academy?: AcademyState };

const SQUADS: Squad[] = [
  { name: "squad-alpha", members: ["torin-04", "nyx-05"] },
  { name: "squad-beta", members: ["kora-02", "cipher-03"] },
];
// Squad specializations for task auto-assign. Not yet configured anywhere in the codebase, so no task is auto-assigned until this is filled in.
// Specialization map: which board categories each squad is suited to. Only squads with real members are listed.
// Live squads: squad-alpha (torin-04, nyx-05, both DEV) and squad-beta (kora-02, cipher-03). Design squads T1, T3-T6 have no member roster in the codebase yet, so they are not configured here.
// APEX-locked categories (DECREE, TRIBUNAL_LEGAL, REALLIFE_CALENDAR, STATE_ARCH, QUANTUM_GRID, BLACK_MARKET, DIPLOMACY_INTER_SYSTEM, BIOMED_AUGMENTATION) are never auto-assigned, so they are omitted.
const SPECIALIZATIONS: Record<string, Category[]> = {
"squad-alpha": ["ROUTINE_DEV", "HEARTBEAT", "CYBER_DEFENSE", "AUDIT", "EXT_TOOLS", "FRONTEND_UI"],
"squad-beta": ["BUDGET", "DISTRICT", "ASMC_MORALE", "ORBITAL_LOGISTICS", "ARCHITECTURE_CIVIC", "ENERGY_FUSION", "RECYCLING_WASTE", "ENTERTAINMENT_HOLODECK"],
// Design squads T1, T3-T6 (roster confirmed by Felix). Specialisations taken from the Board seed notes. APEX categories omitted by design.
"T1": ["ROUTINE_DEV", "HEARTBEAT", "CYBER_DEFENSE", "RECYCLING_WASTE", "TRADING_MARKET"],
"T3": ["DISTRICT", "AUDIT", "CYBER_DEFENSE", "ENERGY_FUSION"],
"T4": ["DISTRICT", "ORBITAL_LOGISTICS", "ARCHITECTURE_CIVIC", "ENERGY_FUSION", "ENTERTAINMENT_HOLODECK", "TRADING_MARKET"],
"T5": ["AUDIT", "ORBITAL_LOGISTICS", "ENERGY_FUSION", "TRADING_MARKET"],
"T6": ["ARCHITECTURE_CIVIC", "FRONTEND_UI", "RECYCLING_WASTE", "ENTERTAINMENT_HOLODECK", "ASMC_MORALE"],
};
// Design squads as assignment candidates. Derived deterministically from squad_roster.ts. Never used by boardTick.
const DESIGN_SQUADS: { name: string; members: string[] }[] = ROSTER_SQUADS.map((name, i) => ({ name, members: membersFor(i) }));
// Members of every design squad that specialises in TRADING_MARKET.
function tradingMemberIds(): string[] {
  return DESIGN_SQUADS.filter((d) => (SPECIALIZATIONS[d.name] ?? []).indexOf("TRADING_MARKET") !== -1).flatMap((d) => d.members);
}
// Standing voters for squad quorum motions. Motions are opened elsewhere; with no open motions this is a no-op.
const VOTERS: Voter[] = SQUADS.flatMap((s) => s.members.map((m) => ({ id: m, kind: "SQUAD" as const })));
const MAX_AUTONOMY_LEDGER = 256;
// Board is seeded once from tasks/bulletin_board_seed.json the first time, then carried in state.
// Returns the stored board as-is when it has the expected shape. Returns undefined only when there is no board at all.
// A stored board that is present but malformed is kept and reported, never silently replaced by an empty one.
function boardFrom(prev: unknown): BoardState | undefined {
  if (!prev || typeof prev !== "object" || !("board" in prev)) return undefined;
  const b = prev.board;
  if (!b || typeof b !== "object") return undefined;
  if (!("tasks" in b) || !Array.isArray(b.tasks)) return undefined;
  if (!("log" in b) || !Array.isArray(b.log)) return undefined;
  const tick = "tick" in b && typeof b.tick === "number" ? b.tick : 0;
  const version = "version" in b && typeof b.version === "number" ? b.version : 1;
  return { version, tick, tasks: b.tasks, log: b.log };
}

// Autonomy state migration: a missing or malformed piece starts empty. Existing valid pieces are kept.
function autonomyFrom(prev: unknown): AutonomyState {
  const a = prev && typeof prev === "object" && "autonomy" in prev ? (prev as { autonomy?: unknown }).autonomy : undefined;
  const o = a && typeof a === "object" ? (a as Record<string, unknown>) : {};
  return {
    heal: o.heal && typeof o.heal === "object" && Array.isArray((o.heal as HealState).incidents) ? (o.heal as HealState) : emptyHealState(),
    rebalance: o.rebalance && typeof o.rebalance === "object" && Array.isArray((o.rebalance as RebalanceState).ledger) ? (o.rebalance as RebalanceState) : emptyRebalanceState(),
    assign: o.assign && typeof o.assign === "object" && Array.isArray((o.assign as AssignState).events) ? (o.assign as AssignState) : emptyAssignState(),
    quorum: o.quorum && typeof o.quorum === "object" && Array.isArray((o.quorum as QuorumState).motions) ? (o.quorum as QuorumState) : emptyQuorumState(),
  };
}

function capLedger<T>(xs: T[]): T[] { return xs.length > MAX_AUTONOMY_LEDGER ? xs.slice(-MAX_AUTONOMY_LEDGER) : xs; }

// Runs the four autonomy modules in fixed order after the board tick. Each module is pure; this is the only place they touch state.
function autonomyTick(board: BoardState, prev: AutonomyState, tickNo: number, academy: AcademyState): { board: BoardState; autonomy: AutonomyState } {
  // 1. Self-heal: no outcome feed exists yet, so outcomes are empty. Hung or failing tasks are still detected from the board log.
  const healSquads: SquadRoster[] = SQUADS.map((s) => ({ name: s.name, members: s.members }));
  const heal = healTick({ board, heal: prev.heal, squads: healSquads, outcomes: [], tick: tickNo });
  let b = heal.board;
  // 2. Workforce rebalance: squad loads are derived from the board, so the balance reflects current work.
  const loadOf = (name: string) => ({
    queued: b.tasks.filter((t) => t.squad === name && t.status === "OPEN").length,
    inProgress: b.tasks.filter((t) => t.squad === name && (t.status === "CLAIMED" || t.status === "IN_PROGRESS")).length,
  });
  const squadLoads: SquadLoad[] = SQUADS.map((s) => ({ name: s.name, members: s.members.slice(), ...loadOf(s.name) }));
  const rb = rebalanceTick({ squads: squadLoads, reserve: [], state: prev.rebalance, tick: tickNo });
  // 3. Task auto-assign: loads come from the post-rebalance squads.
  const specs: SquadSpec[] = rb.squads.map((s) => ({ name: s.name, members: s.members, specializations: SPECIALIZATIONS[s.name] ?? [] }))
    .concat(DESIGN_SQUADS.map((d) => ({ name: d.name, members: d.members, specializations: SPECIALIZATIONS[d.name] ?? [] })));
  const assignLoads = rb.squads.map((s) => ({ name: s.name, ...loadOf(s.name) }));
  const asg = autoAssign({ board: b, squads: specs, loads: assignLoads.concat(DESIGN_SQUADS.map((d) => ({ name: d.name, queued: 0, inProgress: 0 }))), tick: tickNo, state: prev.assign, academy });
  b = asg.board;
  // 4. Squad quorum: resolves open motions whose window has closed. Motions are opened elsewhere.
  const q = quorumTick({ state: prev.quorum, voters: VOTERS, tick: tickNo });
  return {
    board: b,
    autonomy: {
      heal: { ...heal.heal, incidents: capLedger(heal.heal.incidents) },
      rebalance: { ...rb.state, ledger: capLedger(rb.state.ledger) },
      assign: { ...asg.state, events: capLedger(asg.state.events), skips: capLedger(asg.state.skips) },
      quorum: { ...q.state, ledger: capLedger(q.state.ledger) },
    },
  };
}

function opsFrom(prev: unknown): OpsState {
  const o = prev && typeof prev === "object" ? (prev as Record<string, unknown>).ops : undefined;
  const ops = o && typeof o === "object" ? (o as Partial<OpsState>) : {};
  return {
    events: ops.events && Array.isArray(ops.events.items) ? ops.events : emptyQueue(),
    monitor: ops.monitor && typeof ops.monitor === "object" && ops.monitor.groups ? ops.monitor : emptyMonitor(),
    immediateDispatch: false,
  };
}

// Academy state: missing or malformed starts empty. Existing valid certifications are kept.
function academyFrom(prev: unknown): AcademyState {
  const a = prev && typeof prev === "object" && "academy" in prev ? (prev as { academy?: unknown }).academy : undefined;
  return a && typeof a === "object" && Array.isArray((a as AcademyState).exams) && (a as AcademyState).certs ? (a as AcademyState) : emptyAcademy();
}

// Persist only licenses a member can actually use, plus a bounded audit trail.
// The full 200 x 13 baseline exam matrix is transient and exceeds the runtime's state limit.
function compactAcademy(academy: AcademyState): AcademyState {
  const certs = Object.fromEntries(Object.entries(academy.certs).filter(([, cert]) =>
    DESIGN_SQUADS.some((s) => s.members.includes(cert.citizenId) && (SPECIALIZATIONS[s.name] ?? []).some((category) => category === cert.category))
  ));
  return { ...academy, certs, exams: academy.exams.slice(-256) };
}

function loadState(prev: unknown): CityState {
  if (prev && typeof prev === "object" && "tick" in prev && "roster" in prev && "ledger" in prev && "incidents" in prev) {
    const t = prev.tick;
    const r = prev.roster;
    const l = prev.ledger;
    const i = prev.incidents;
    const w = "workforce" in prev ? prev.workforce : undefined;
    if (typeof t === "number" && Array.isArray(r) && l && typeof l === "object" && Array.isArray(i)) {
      const wf = w && typeof w === "object" && "workers" in w && "board" in w ? (w as WorkforceState) : createWorkforce(r);
      return { tick: t, roster: r, ledger: { ...l } as Ledger, incidents: i, workforce: wf };
    }
  }
  return createCity(buildCitizenRoster(200));
}

// Most recent serialised HUD snapshot from this run (null if serialisation failed). Read by the publisher.
export let lastHudSnapshot: string | null = null;

export async function automation() {
  const prevRaw = readState();
  const state = loadState(prevRaw);
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }));
  const report = tick(state, hour);
  // Board migration: a missing or older board is merged with the 46-task seed. Existing task states are never changed.
  const resolved = resolveBoard(boardFrom(prevRaw), BOARD_SEED.tasks, () => loadSeed(BOARD_SEED));
  const boardAfterTick = boardTick(resolved.board, SQUADS, report.state.tick);
  // Ops state (event queue + error monitor). Missing in older saves, so it starts empty.
  const prevOps = opsFrom(prevRaw);
  let monitor = prevOps.monitor;
  // Academy baseline: the first run examines every citizen once (deterministic scores). Later runs keep the stored certificates.
  const priorAcademy = academyFrom(prevRaw);
  let academy = Object.keys(priorAcademy.certs).length === 0 ? runExams(priorAcademy, state.roster.map((c) => c.id), report.state.tick) : priorAcademy;
  // Trade Hub baseline: Mercator qualification for the first 40 citizens, once. Trading certificates expire after 48 ticks and are renewed by the Academy step.
  const hasTrading = Object.values(academy.certs).some((c) => c.category === TRADING_CATEGORY);
  // Qualify every member of a squad that specialises in trading, so the trading squads are not left empty.
  if (!hasTrading) for (const id of tradingMemberIds()) academy = qualifyTrader(academy, id, report.state.tick);
  let auto: { board: BoardState; autonomy: AutonomyState };
  try {
    auto = autonomyTick(boardAfterTick, autonomyFrom(prevRaw), report.state.tick, academy);
  } catch (e) {
    // A failing autonomy step is recorded by the internal monitor. The city tick and the board are kept, not lost.
    monitor = captureError(monitor, e, { tick: report.state.tick, module: "autonomy" }).state;
    auto = { board: boardAfterTick, autonomy: autonomyFrom(prevRaw) };
  }
  // Event queue: tasks that completed since the last run trigger an immediate follow-up on the next dispatch.
  let events: EventQueue = prevOps.events;
  const prevDone = new Set((resolved.board.tasks || []).filter((t) => t.status === "DONE").map((t) => t.id));
  for (const t of auto.board.tasks) if (t.status === "DONE" && !prevDone.has(t.id)) events = pushEvent(events, { kind: "TASK_DONE", key: t.id, tick: report.state.tick });
  // Monitor recovery: recurring runtime errors become RUNTIME_RECOVERY incidents. Board tasks are never touched here.
  const recovered = recoverFromMonitor({ heal: auto.autonomy.heal, monitor, tick: report.state.tick });
  auto = { board: auto.board, autonomy: { ...auto.autonomy, heal: { ...recovered.heal, incidents: capLedger(recovered.heal.incidents) } } };
  const ops: OpsState = { events, monitor, immediateDispatch: shouldDispatchNow(events) };
  if (!report.balanced) throw new Error("ledger imbalance at tick " + report.state.tick);
  const next: HeartState = {
    tick: report.state.tick,
    roster: report.state.roster,
    ledger: { ...report.state.ledger, txs: report.state.ledger.txs.slice(-256) },
    incidents: report.state.incidents,
    workforce: report.state.workforce ?? createWorkforce(report.state.roster),
    board: auto.board,
    autonomy: auto.autonomy,
    academy: compactAcademy(academy),
    ops,
  };
  writeState(next);
  // Publish the live HUD snapshot for the static page. Serialised here; the caller of the runtime delivers it to hud/live.json.
  // Failure to serialise must not block the city tick, so it is reported in the return value instead of thrown.
  try { lastHudSnapshot = serialiseLiveHud(next, new Date()); } catch (e) { lastHudSnapshot = null; }
  return null;
}
