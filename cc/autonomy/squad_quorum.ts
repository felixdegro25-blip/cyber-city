// Squad Quorum Resolve (Module 4). Pure: tallies motions and votes across squads and district chairs, and returns updated motions, ledger events and actions.
// Standard motions pass on a simple majority of cast votes. Constitutional and inter-district motions need a supermajority (66%).
// Quorum: a motion needs participation of at least 60% of eligible voters. Ties resolve by a weighted vote (a chair counts 2). A tie that remains is escalated.
// Timeout: an expired motion without quorum is DEFERRED once (re-opened), then ESCALATED on a second expiry.
// APEX-00 veto is absolute: it can be applied to any non-terminal motion at any tick and overrides every other outcome.

export const QUORUM_VERSION = 1;
export const QUORUM_RATIO = 0.6;
export const MAJORITY_RATIO = 0.5;        // strictly greater than this passes a standard motion
export const SUPERMAJORITY_RATIO = 0.66;  // at least this passes a constitutional motion
export const CHAIR_WEIGHT = 2;
export const VOTING_WINDOW_TICKS = 6;
export const MAX_DEFERRALS = 1;

export type Scope = "STANDARD" | "CONSTITUTIONAL" | "INTER_DISTRICT";
export type MotionStatus = "OPEN" | "DEFERRED" | "PASSED" | "REJECTED" | "EXPIRED" | "ESCALATED" | "VETOED";
export type Choice = "YES" | "NO";
export type VoterKind = "SQUAD" | "CHAIR";
export interface Voter { id: string; kind: VoterKind; }
export interface Motion { id: string; title: string; scope: Scope; openedTick: number; deadlineTick: number; status: MotionStatus; deferrals: number; }
export interface Vote { motionId: string; voterId: string; choice: Choice; tick: number; }
export interface LedgerEvent { seq: number; tick: number; motionId: string; kind: "OPENED" | "VOTE" | "PASSED" | "REJECTED" | "EXPIRED" | "DEFERRED" | "ESCALATED" | "VETOED" | "TIE_ESCALATED"; detail: string; }
export interface QuorumConfig { quorumRatio: number; chairWeight: number; votingWindowTicks: number; maxDeferrals: number; }
export interface QuorumState { version: number; seq: number; motions: Motion[]; votes: Vote[]; ledger: LedgerEvent[]; }
export interface QuorumAction { kind: "APEX_ALERT" | "ESCALATE_TO_APEX" | "REOPEN"; motionId: string; tick: number; text: string; }
export interface QuorumResult { state: QuorumState; actions: QuorumAction[]; }

export function emptyQuorumState(): QuorumState { return { version: QUORUM_VERSION, seq: 0, motions: [], votes: [], ledger: [] }; }

export function defaultQuorumConfig(over: Partial<QuorumConfig> = {}): QuorumConfig {
  return {
    quorumRatio: over.quorumRatio ?? QUORUM_RATIO,
    chairWeight: over.chairWeight ?? CHAIR_WEIGHT,
    votingWindowTicks: over.votingWindowTicks ?? VOTING_WINDOW_TICKS,
    maxDeferrals: over.maxDeferrals ?? MAX_DEFERRALS,
  };
}

// Pass threshold by scope: standard needs a simple majority, constitutional and inter-district need a supermajority.
export function thresholdFor(scope: Scope): number {
  return scope === "STANDARD" ? MAJORITY_RATIO : SUPERMAJORITY_RATIO;
}

// Weight of a voter. Chairs carry extra weight, so they break ties between squads.
export function weightOf(v: Voter, cfg: QuorumConfig): number {
  return v.kind === "CHAIR" ? cfg.chairWeight : 1;
}

// Latest vote per voter, so a voter can change their mind during the window but is counted once.
export function latestVotes(votes: Vote[], motionId: string): Map<string, Vote> {
  const m = new Map<string, Vote>();
  for (const v of votes) {
    if (v.motionId !== motionId) continue;
    const prev = m.get(v.voterId);
    if (!prev || v.tick >= prev.tick) m.set(v.voterId, v);
  }
  return m;
}

export interface Tally { yes: number; no: number; eligibleWeight: number; castWeight: number; participation: number; yesShare: number; }

// Weighted tally across eligible voters. Participation is cast weight over eligible weight.
export function tally(motionId: string, voters: Voter[], votes: Vote[], cfg: QuorumConfig): Tally {
  const latest = latestVotes(votes, motionId);
  const eligible = new Map(voters.map((v) => [v.id, v]));
  let yes = 0, no = 0, eligibleWeight = 0;
  for (const v of voters) eligibleWeight += weightOf(v, cfg);
  for (const [voterId, vote] of latest) {
    const v = eligible.get(voterId);
    if (!v) continue; // votes from non-eligible voters are ignored
    const w = weightOf(v, cfg);
    if (vote.choice === "YES") yes += w; else no += w;
  }
  const castWeight = yes + no;
  return {
    yes, no, eligibleWeight, castWeight,
    participation: eligibleWeight === 0 ? 0 : castWeight / eligibleWeight,
    yesShare: castWeight === 0 ? 0 : yes / castWeight,
  };
}

function ledgerAdd(s: QuorumState, tick: number, motionId: string, kind: LedgerEvent["kind"], detail: string): QuorumState {
  const seq = s.seq + 1;
  return { ...s, seq, ledger: s.ledger.concat([{ seq, tick, motionId, kind, detail }]) };
}

function setStatus(s: QuorumState, id: string, status: MotionStatus, deadlineTick?: number, deferrals?: number): QuorumState {
  return { ...s, motions: s.motions.map((m) => (m.id === id ? { ...m, status, deadlineTick: deadlineTick ?? m.deadlineTick, deferrals: deferrals ?? m.deferrals } : m)) };
}

// Terminal statuses are final: once a motion has an outcome, no later step may change it.
export const TERMINAL: MotionStatus[] = ["PASSED", "REJECTED", "VETOED"];

// Opens a motion. Starts OPEN with a deadline one voting window ahead.
export function openMotion(s: QuorumState, m: { id: string; title: string; scope: Scope }, tick: number, cfg: QuorumConfig): QuorumState {
  if (s.motions.some((x) => x.id === m.id)) throw new Error("duplicate motion " + m.id);
  const rec: Motion = { id: m.id, title: m.title, scope: m.scope, openedTick: tick, deadlineTick: tick + cfg.votingWindowTicks, status: "OPEN", deferrals: 0 };
  return ledgerAdd({ ...s, motions: s.motions.concat([rec]) }, tick, m.id, "OPENED", m.scope + ": " + m.title);
}

// Records a vote. Rejected for unknown, closed, or after-deadline motions; allowed to change a vote while the motion is open.
export function castVote(s: QuorumState, v: Vote, voters: Voter[]): QuorumState {
  const m = s.motions.find((x) => x.id === v.motionId);
  if (!m) throw new Error("unknown motion " + v.motionId);
  if (m.status !== "OPEN" && m.status !== "DEFERRED") throw new Error("motion " + v.motionId + " is " + m.status);
  if (v.tick > m.deadlineTick) throw new Error("vote after deadline on " + v.motionId);
  if (!voters.some((x) => x.id === v.voterId)) throw new Error("voter " + v.voterId + " not eligible");
  const next: QuorumState = { ...s, votes: s.votes.concat([v]) };
  return ledgerAdd(next, v.tick, v.motionId, "VOTE", v.voterId + " voted " + v.choice);
}

// Applies the APEX-00 veto. Absolute: overrides any status except an already-VETOED motion. A PASSED motion can still be vetoed.
export function apexVeto(s: QuorumState, motionId: string, tick: number): { state: QuorumState; action: QuorumAction } {
  const m = s.motions.find((x) => x.id === motionId);
  if (!m) throw new Error("unknown motion " + motionId);
  if (m.status === "VETOED") throw new Error("motion " + motionId + " already vetoed");
  const next = ledgerAdd(setStatus(s, motionId, "VETOED"), tick, motionId, "VETOED", "APEX-00 veto applied (was " + m.status + ")");
  return { state: next, action: { kind: "APEX_ALERT", motionId, tick, text: "APEX-00 vetoed " + motionId + " at tick " + tick + "." } };
}

// Resolves one motion at the current tick, given its eligible voters. Returns the new state and any actions.
export function resolveMotion(s: QuorumState, motionId: string, voters: Voter[], tick: number, cfg: QuorumConfig): { state: QuorumState; actions: QuorumAction[] } {
  const m = s.motions.find((x) => x.id === motionId);
  if (!m) throw new Error("unknown motion " + motionId);
  if (TERMINAL.indexOf(m.status) !== -1 || m.status === "ESCALATED" || m.status === "EXPIRED") return { state: s, actions: [] };
  const t = tally(motionId, voters, s.votes, cfg);
  const threshold = thresholdFor(m.scope);
  const hasQuorum = t.participation >= cfg.quorumRatio;

  // Decision is only possible with quorum, and only after the voting window closes or every eligible voter has voted.
  const everyoneVoted = latestVotes(s.votes, motionId).size >= voters.length;
  const windowClosed = tick >= m.deadlineTick;
  if (!windowClosed && !everyoneVoted) return { state: s, actions: [] };

  if (!hasQuorum) {
    // Record the timeout first when the window has closed, then the follow-up step.
    const base = windowClosed ? ledgerAdd(s, tick, motionId, "EXPIRED", "window closed at " + m.deadlineTick + " with " + pct(t.participation) + " participation") : s;
    if (m.deferrals < cfg.maxDeferrals) {
      const next = ledgerAdd(setStatus(base, motionId, "DEFERRED", tick + cfg.votingWindowTicks, m.deferrals + 1), tick, motionId, "DEFERRED", "quorum not reached (" + pct(t.participation) + " of " + pct(cfg.quorumRatio) + " needed); reopened");
      return { state: next, actions: [{ kind: "REOPEN", motionId, tick, text: motionId + " deferred for another voting window." }] };
    }
    const next = ledgerAdd(setStatus(base, motionId, "ESCALATED"), tick, motionId, "ESCALATED", "quorum not reached after deferral; escalated to APEX-00");
    return { state: next, actions: [{ kind: "ESCALATE_TO_APEX", motionId, tick, text: motionId + " lacked quorum twice and is escalated to APEX-00." }] };
  }

  // Tie check on the weighted share. A tie that remains after weighting is escalated, not decided.
  if (t.castWeight > 0 && t.yes === t.no) {
    const next = ledgerAdd(setStatus(s, motionId, "ESCALATED"), tick, motionId, "TIE_ESCALATED", "weighted tie (" + t.yes + " to " + t.no + "); escalated to APEX-00");
    return { state: next, actions: [{ kind: "ESCALATE_TO_APEX", motionId, tick, text: motionId + " tied on weighted vote and is escalated to APEX-00." }] };
  }

  const pass = m.scope === "STANDARD" ? t.yesShare > threshold : t.yesShare >= threshold;
  const status: MotionStatus = pass ? "PASSED" : "REJECTED";
  const kind: LedgerEvent["kind"] = pass ? "PASSED" : "REJECTED";
  const next = ledgerAdd(setStatus(s, motionId, status), tick, motionId, kind, "yes " + pct(t.yesShare) + " vs threshold " + pct(threshold) + " (" + m.scope + ")");
  return { state: next, actions: [] };
}

// Marks motions past their deadline, without a decision, as EXPIRED. Used when the window closes with no outcome.
export function expireStale(s: QuorumState, tick: number): QuorumState {
  let next = s;
  for (const m of s.motions) {
    if (m.status === "OPEN" && tick > m.deadlineTick) next = ledgerAdd(setStatus(next, m.id, "EXPIRED"), tick, m.id, "EXPIRED", "voting window closed without a decision");
  }
  return next;
}

function pct(x: number): string { return Math.round(x * 100) + "%"; }

// One quorum pass over all motions: resolve every open motion whose window has closed or is fully voted.
export function quorumTick(input: { state: QuorumState; voters: Voter[]; tick: number; config?: Partial<QuorumConfig> }): QuorumResult {
  const cfg = defaultQuorumConfig(input.config);
  let state: QuorumState = { ...input.state, motions: input.state.motions.slice(), votes: input.state.votes.slice(), ledger: input.state.ledger.slice() };
  const actions: QuorumAction[] = [];
  for (const m of input.state.motions) {
    if (m.status !== "OPEN" && m.status !== "DEFERRED") continue;
    const r = resolveMotion(state, m.id, input.voters, input.tick, cfg);
    state = r.state;
    actions.push(...r.actions);
  }
  return { state, actions };
}
