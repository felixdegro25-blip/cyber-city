// D7 audit ledger for the WWW Exit Gate. Append-only hash chain: each entry commits to the previous entry's hash.
// Editing, deleting, reordering, or inserting any past entry breaks verification at that index.
import { sha256Hex } from "./sha256.ts";
import type { Request, Decision } from "./policy.ts";

export interface Entry {
  seq: number;          // 0-based, must equal position in the chain
  at: string;           // ISO 8601
  agentId: string;
  host: string;
  method: string;
  outcome: "ALLOWED" | "DENIED";
  code: string;         // decision code or "OK"
  reason: string;
  prevHash: string;     // hash of the previous entry, or GENESIS
  hash: string;         // sha256 over the canonical body
}

export const GENESIS = "GENESIS";

// Canonical body: fixed field order, so the hash is reproducible.
export function canonicalBody(e: Omit<Entry, "hash">): string {
  return [e.seq, e.at, e.agentId, e.host, e.method, e.outcome, e.code, e.reason, e.prevHash].map((x) => JSON.stringify(x)).join("|");
}

export function hashEntry(e: Omit<Entry, "hash">): string {
  return sha256Hex(canonicalBody(e));
}

export function append(chain: Entry[], req: Request, decision: Decision, at: string): Entry[] {
  const seq = chain.length;
  const prevHash = seq === 0 ? GENESIS : chain[seq - 1].hash;
  const body = {
    seq,
    at,
    agentId: req.agentId,
    host: req.host,
    method: req.method,
    outcome: decision.allow ? ("ALLOWED" as const) : ("DENIED" as const),
    code: decision.allow ? "OK" : decision.code,
    reason: decision.allow ? "" : decision.reason,
    prevHash,
  };
  return [...chain, { ...body, hash: hashEntry(body) }];
}

// Returns the index of the first broken entry, or -1 when the whole chain verifies.
export function verify(chain: Entry[]): { ok: boolean; brokenAt: number } {
  let prev = GENESIS;
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    const { hash, ...body } = e;
    if (e.seq !== i) return { ok: false, brokenAt: i };
    if (e.prevHash !== prev) return { ok: false, brokenAt: i };
    if (hashEntry(body) !== hash) return { ok: false, brokenAt: i };
    prev = hash;
  }
  return { ok: true, brokenAt: -1 };
}
