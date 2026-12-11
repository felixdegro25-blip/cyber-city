// Workforce Rebalance (Module 2). Pure: given squad rosters, backlog metrics, the unassigned WRK reserve pool and config,
// returns updated rosters, the remaining reserve and an append-only shift ledger. Reserve units go to overloaded squads first;
// otherwise one unit shifts from an underutilized squad to the most overloaded one. Floors and cooldowns prevent thrashing.

export const REBALANCE_VERSION = 1;
export const MIN_SQUAD_SIZE = 1;
export const OVERLOAD_RATIO = 2;      // backlog per unit above this marks a squad overloaded
export const UNDERUSE_RATIO = 0.5;    // backlog per unit below this (with spare units) marks a squad underutilized
export const COOLDOWN_TICKS = 3;      // a unit that moved may not move again for this many ticks
export const MAX_SHIFTS_PER_TICK = 4; // global cap so one tick cannot reshuffle the city

export interface SquadLoad { name: string; members: string[]; queued: number; inProgress: number; }
export interface RebalanceConfig { minSquadSize: number; overloadRatio: number; underuseRatio: number; cooldownTicks: number; maxShiftsPerTick: number; }
export interface ShiftEntry { seq: number; tick: number; unit: string; count: number; fromSquad: string | null; toSquad: string; reason: "RESERVE_ALLOCATION" | "SQUAD_SHIFT"; }
export interface RebalanceState { version: number; seq: number; lastMoved: Record<string, number>; ledger: ShiftEntry[]; }
export interface RebalanceResult { squads: SquadLoad[]; reserve: string[]; state: RebalanceState; shifts: ShiftEntry[]; overloaded: string[]; underutilized: string[]; }

export function emptyRebalanceState(): RebalanceState { return { version: REBALANCE_VERSION, seq: 0, lastMoved: {}, ledger: [] }; }

export function defaultRebalanceConfig(over: Partial<RebalanceConfig> = {}): RebalanceConfig {
  return {
    minSquadSize: over.minSquadSize ?? MIN_SQUAD_SIZE,
    overloadRatio: over.overloadRatio ?? OVERLOAD_RATIO,
    underuseRatio: over.underuseRatio ?? UNDERUSE_RATIO,
    cooldownTicks: over.cooldownTicks ?? COOLDOWN_TICKS,
    maxShiftsPerTick: over.maxShiftsPerTick ?? MAX_SHIFTS_PER_TICK,
  };
}

// Load per unit: total backlog (queued plus in-progress) divided by the squad's size. A squad with no units and any backlog is infinitely loaded.
export function loadPerUnit(s: SquadLoad): number {
  const work = s.queued + s.inProgress;
  if (s.members.length === 0) return work > 0 ? Infinity : 0;
  return work / s.members.length;
}

// Classifies every squad. Overloaded squads have work above the threshold; underutilized squads have spare units above the floor.
export function classify(squads: SquadLoad[], cfg: RebalanceConfig): { overloaded: string[]; underutilized: string[] } {
  const overloaded: string[] = [];
  const underutilized: string[] = [];
  for (const s of squads) {
    const l = loadPerUnit(s);
    if (l > cfg.overloadRatio) overloaded.push(s.name);
    else if (l < cfg.underuseRatio && s.members.length > cfg.minSquadSize) underutilized.push(s.name);
  }
  return { overloaded, underutilized };
}

function coolingDown(state: RebalanceState, unit: string, tick: number, cfg: RebalanceConfig): boolean {
  const last = state.lastMoved[unit];
  return last !== undefined && tick - last < cfg.cooldownTicks;
}

// Overloaded squads, most loaded first, ties broken by name so the result is deterministic.
function byLoadDesc(a: SquadLoad, b: SquadLoad): number {
  const d = loadPerUnit(b) - loadPerUnit(a);
  if (d !== 0 && !Number.isNaN(d)) return d;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

// Applies one rebalance step. Input objects are never mutated.
export function rebalanceTick(input: { squads: SquadLoad[]; reserve: string[]; state: RebalanceState; tick: number; config?: Partial<RebalanceConfig> }): RebalanceResult {
  const cfg = defaultRebalanceConfig(input.config);
  let squads = input.squads.map((s) => ({ ...s, members: s.members.slice() }));
  let reserve = input.reserve.slice();
  let state: RebalanceState = { ...input.state, lastMoved: { ...input.state.lastMoved }, ledger: input.state.ledger.slice() };
  const shifts: ShiftEntry[] = [];

  const record = (unit: string, from: string | null, to: string, reason: ShiftEntry["reason"]) => {
    const seq = state.seq + 1;
    const e: ShiftEntry = { seq, tick: input.tick, unit, count: 1, fromSquad: from, toSquad: to, reason };
    state = { ...state, seq, lastMoved: { ...state.lastMoved, [unit]: input.tick }, ledger: state.ledger.concat([e]) };
    shifts.push(e);
  };
  const addTo = (name: string, unit: string) => { squads = squads.map((s) => (s.name === name ? { ...s, members: s.members.concat([unit]) } : s)); };
  const removeFrom = (name: string, unit: string) => { squads = squads.map((s) => (s.name === name ? { ...s, members: s.members.filter((m) => m !== unit) } : s)); };

  const first = classify(squads, cfg);
  const overloadedNow = squads.filter((s) => first.overloaded.indexOf(s.name) !== -1).sort(byLoadDesc);

  // 1. Reserve allocation: one reserve unit per overloaded squad per tick while the pool lasts.
  for (const s of overloadedNow) {
    if (shifts.length >= cfg.maxShiftsPerTick) break;
    const idx = reserve.findIndex((u) => !coolingDown(state, u, input.tick, cfg));
    if (idx === -1) break;
    const unit = reserve[idx];
    reserve = reserve.filter((_, i) => i !== idx);
    addTo(s.name, unit);
    record(unit, null, s.name, "RESERVE_ALLOCATION");
  }

  // 2. Squad shifts: for each still-overloaded squad, take one unit from the least loaded squad that stays above the floor.
  const stillOver = squads.filter((s) => classify([s], cfg).overloaded.length === 1 && loadPerUnit(s) > cfg.overloadRatio).sort(byLoadDesc);
  for (const dst of stillOver) {
    if (shifts.length >= cfg.maxShiftsPerTick) break;
    const donors = squads
      .filter((s) => s.name !== dst.name && s.members.length > cfg.minSquadSize && loadPerUnit(s) < cfg.underuseRatio)
      .sort((a, b) => loadPerUnit(a) - loadPerUnit(b) || (a.name < b.name ? -1 : 1));
    for (const src of donors) {
      // Anti-oscillation: do not move a unit back to the squad it just came from within the cooldown window.
      const unit = src.members.find((u) => !coolingDown(state, u, input.tick, cfg) && !reversedRecently(state, u, dst.name, input.tick, cfg));
      if (unit === undefined) continue;
      removeFrom(src.name, unit);
      addTo(dst.name, unit);
      record(unit, src.name, dst.name, "SQUAD_SHIFT");
      break;
    }
  }

  return { squads, reserve, state, shifts, overloaded: first.overloaded, underutilized: first.underutilized };
}

// True when the unit moved from the destination squad to somewhere else within the cooldown window.
function reversedRecently(state: RebalanceState, unit: string, toSquad: string, tick: number, cfg: RebalanceConfig): boolean {
  for (let i = state.ledger.length - 1; i >= 0; i--) {
    const e = state.ledger[i];
    if (tick - e.tick >= cfg.cooldownTicks) break;
    if (e.unit === unit && e.fromSquad === toSquad) return true;
  }
  return false;
}
