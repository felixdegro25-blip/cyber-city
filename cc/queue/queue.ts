// Persistent task queue for Cyber-City. Separate file (queue.json) from the Phase 1 city state; it never changes CityState or its schema.
// Features: priority tiers, dependencies (blocked until deps are DONE), lease timeouts (TTL), retries with exponential backoff, dead-letter state,
// and atomic crash recovery (write temp, then rename; the loader rejects invalid files and never reads partial writes).
import { writeFileSync, readFileSync, existsSync, renameSync, unlinkSync } from "fs";

export const PRIORITIES = ["CRITICAL", "HIGH", "NORMAL", "LOW"] as const;
export type Priority = typeof PRIORITIES[number];
const RANK: Record<Priority, number> = { CRITICAL: 0, HIGH: 1, NORMAL: 2, LOW: 3 };

export type QueueStatus = "PENDING" | "LEASED" | "DONE" | "DEAD";

export interface QueueItem {
  id: string;                 // matches a city task id (e.g. T-STORE)
  priority: Priority;
  status: QueueStatus;
  enqueueSeq: number;         // FIFO tie-break within a priority tier
  deps: string[];             // ids that must be DONE first
  requiredRole: string | null; // e.g. "DEV"; null means any role
  requiredScope: string | null; // e.g. "tasks:build"; null means none
  attempts: number;           // number of times leased
  maxAttempts: number;        // after this many failed attempts the item goes DEAD
  availableAt: number;        // epoch ms; backoff gate
  leaseOwner: string | null;
  leaseExpiresAt: number | null; // epoch ms; lease past this time is expired
  ttlMs: number;              // lease duration
  lastError: string | null;
}

export interface QueueState {
  version: number;
  seq: number;                // monotonic counter for enqueueSeq
  lastOpId: string | null;    // idempotency key of the last applied op batch
  items: QueueItem[];
}

export const QUEUE_VERSION = 1;

export class QueueError extends Error {}

export function emptyQueue(): QueueState {
  return { version: QUEUE_VERSION, seq: 0, lastOpId: null, items: [] };
}

// Validation: returns a list of problems (empty means valid).
export function validateQueue(q: any): string[] {
  const errs: string[] = [];
  if (!q || typeof q !== "object") return ["queue is not an object"];
  if (q.version !== QUEUE_VERSION) errs.push("version must be " + QUEUE_VERSION);
  if (!Number.isInteger(q.seq) || q.seq < 0) errs.push("seq must be a non-negative integer");
  if (q.lastOpId !== null && typeof q.lastOpId !== "string") errs.push("lastOpId must be string or null");
  if (!Array.isArray(q.items)) return errs.concat(["items must be an array"]);
  const ids = new Set<string>();
  for (const it of q.items) {
    if (!it || typeof it.id !== "string" || !it.id) { errs.push("item missing id"); continue; }
    if (ids.has(it.id)) errs.push("duplicate item id " + it.id);
    ids.add(it.id);
    if (PRIORITIES.indexOf(it.priority) < 0) errs.push(it.id + " invalid priority");
    if (["PENDING", "LEASED", "DONE", "DEAD"].indexOf(it.status) < 0) errs.push(it.id + " invalid status");
    if (!Array.isArray(it.deps)) errs.push(it.id + " deps must be array");
    if (!Number.isInteger(it.attempts) || it.attempts < 0) errs.push(it.id + " attempts invalid");
    if (!Number.isInteger(it.maxAttempts) || it.maxAttempts < 1) errs.push(it.id + " maxAttempts invalid");
    if (it.status === "LEASED" && (!it.leaseOwner || typeof it.leaseExpiresAt !== "number")) errs.push(it.id + " LEASED without owner/expiry");
    if (it.status !== "LEASED" && (it.leaseOwner !== null || it.leaseExpiresAt !== null)) errs.push(it.id + " lease fields set while not LEASED");
    if (!Number.isInteger(it.enqueueSeq) || it.enqueueSeq < 1 || it.enqueueSeq > q.seq) errs.push(it.id + " enqueueSeq out of range");
  }
  // Dependencies must reference existing items. Cycles are rejected at enqueue time, but we re-check here.
  for (const it of q.items) if (Array.isArray(it.deps)) for (const d of it.deps) if (!ids.has(d)) errs.push(it.id + " depends on unknown " + d);
  if (errs.length === 0 && hasCycle(q.items)) errs.push("dependency cycle detected");
  return errs;
}

function hasCycle(items: QueueItem[]): boolean {
  const byId = new Map<string, QueueItem>(); for (const it of items) byId.set(it.id, it);
  const state = new Map<string, number>(); // 0 unvisited, 1 visiting, 2 done
  const visit = (id: string): boolean => {
    const st = state.get(id) ?? 0;
    if (st === 1) return true;
    if (st === 2) return false;
    state.set(id, 1);
    const it = byId.get(id);
    if (it) for (const d of it.deps) if (visit(d)) return true;
    state.set(id, 2);
    return false;
  };
  for (const it of items) if (visit(it.id)) return true;
  return false;
}

// Atomic persistence. Writes to a temp file then renames, so a crash leaves either the old or the new file.
export function saveQueue(path: string, q: QueueState): void {
  const problems = validateQueue(q);
  if (problems.length) throw new QueueError("refusing to save invalid queue: " + problems.join("; "));
  const tmp = path + ".tmp";
  writeFileSync(tmp, JSON.stringify(q, null, 2));
  renameSync(tmp, path);
}

export function loadQueue(path: string): QueueState {
  if (!existsSync(path)) return emptyQueue();
  let parsed: any;
  try { parsed = JSON.parse(readFileSync(path, "utf8")); } catch (e) { throw new QueueError("queue file is not valid JSON: " + path); }
  const problems = validateQueue(parsed);
  if (problems.length) throw new QueueError("queue file failed validation: " + problems.join("; "));
  return parsed as QueueState;
}

// Pure operations. Each returns a new state and never mutates the input.

export interface EnqueueSpec {
  id: string;
  priority?: Priority;
  deps?: string[];
  requiredRole?: string | null;
  requiredScope?: string | null;
  maxAttempts?: number;
  ttlMs?: number;
}

export function enqueue(q: QueueState, spec: EnqueueSpec, now: number): QueueState {
  if (q.items.some((i) => i.id === spec.id)) throw new QueueError("duplicate id " + spec.id);
  const seq = q.seq + 1;
  const item: QueueItem = {
    id: spec.id,
    priority: spec.priority ?? "NORMAL",
    status: "PENDING",
    enqueueSeq: seq,
    deps: spec.deps ?? [],
    requiredRole: spec.requiredRole ?? null,
    requiredScope: spec.requiredScope ?? null,
    attempts: 0,
    maxAttempts: spec.maxAttempts ?? 3,
    availableAt: now,
    leaseOwner: null,
    leaseExpiresAt: null,
    ttlMs: spec.ttlMs ?? 60000,
    lastError: null,
  };
  const next = { ...q, seq, items: [...q.items, item] };
  const problems = validateQueue(next);
  if (problems.length) throw new QueueError("enqueue would produce invalid queue: " + problems.join("; "));
  return next;
}

// Expire leases whose TTL has passed. An expired lease returns the item to PENDING, or to DEAD if attempts are exhausted.
export function expireLeases(q: QueueState, now: number): QueueState {
  return { ...q, items: q.items.map((it) => {
    if (it.status !== "LEASED" || it.leaseExpiresAt === null || it.leaseExpiresAt > now) return it;
    const exhausted = it.attempts >= it.maxAttempts;
    return { ...it, status: exhausted ? "DEAD" : "PENDING", leaseOwner: null, leaseExpiresAt: null,
      availableAt: exhausted ? it.availableAt : now + backoffMs(it.attempts),
      lastError: "lease expired (attempt " + it.attempts + ")" };
  }) };
}

// Exponential backoff: 1s, 2s, 4s, ... capped at 5 minutes.
export function backoffMs(attempts: number): number {
  const base = 1000 * Math.pow(2, Math.max(0, attempts - 1));
  return Math.min(base, 300000);
}

// Whether an item may be leased now: pending, past its backoff, and all deps DONE.
export function isReady(q: QueueState, it: QueueItem, now: number): boolean {
  if (it.status !== "PENDING") return false;
  if (it.availableAt > now) return false;
  for (const d of it.deps) {
    const dep = q.items.find((i) => i.id === d);
    if (!dep || dep.status !== "DONE") return false;
  }
  return true;
}

// Ordering: priority tier first, then FIFO by enqueueSeq.
export function compareItems(a: QueueItem, b: QueueItem): number {
  if (RANK[a.priority] !== RANK[b.priority]) return RANK[a.priority] - RANK[b.priority];
  return a.enqueueSeq - b.enqueueSeq;
}

// Lease the next ready item for an owner. Returns the new state and the leased item (or null).
export function lease(q: QueueState, owner: string, now: number, opts: { role?: string | null; scope?: string | null } = {}): { state: QueueState; item: QueueItem | null } {
  const ready = q.items
    .filter((it) => isReady(q, it, now))
    .filter((it) => (it.requiredRole === null || it.requiredRole === (opts.role ?? null)))
    .filter((it) => (it.requiredScope === null || it.requiredScope === (opts.scope ?? null)))
    .sort(compareItems);
  if (ready.length === 0) return { state: q, item: null };
  const pick = ready[0];
  const leased: QueueItem = { ...pick, status: "LEASED", attempts: pick.attempts + 1, leaseOwner: owner, leaseExpiresAt: now + pick.ttlMs };
  return { state: { ...q, items: q.items.map((it) => (it.id === pick.id ? leased : it)) }, item: leased };
}

// Mark a leased item done. Only the current lease owner may complete it.
export function complete(q: QueueState, id: string, owner: string, now: number): QueueState {
  const it = q.items.find((i) => i.id === id);
  if (!it) throw new QueueError("unknown item " + id);
  if (it.status !== "LEASED" || it.leaseOwner !== owner) throw new QueueError(id + " is not leased by " + owner);
  if (it.leaseExpiresAt !== null && it.leaseExpiresAt <= now) throw new QueueError("lease on " + id + " has expired");
  return { ...q, items: q.items.map((i) => (i.id === id ? { ...i, status: "DONE", leaseOwner: null, leaseExpiresAt: null, lastError: null } : i)) };
}

// Report a failed attempt. Retries with backoff until maxAttempts, then dead-letters the item.
export function fail(q: QueueState, id: string, owner: string, error: string, now: number): QueueState {
  const it = q.items.find((i) => i.id === id);
  if (!it) throw new QueueError("unknown item " + id);
  if (it.status !== "LEASED" || it.leaseOwner !== owner) throw new QueueError(id + " is not leased by " + owner);
  const exhausted = it.attempts >= it.maxAttempts;
  return { ...q, items: q.items.map((i) => (i.id === id ? { ...i,
    status: exhausted ? "DEAD" : "PENDING",
    leaseOwner: null, leaseExpiresAt: null,
    availableAt: exhausted ? i.availableAt : now + backoffMs(i.attempts),
    lastError: error } : i)) };
}

// Requeue a dead item (operator action): resets attempts and returns it to PENDING.
export function requeueDead(q: QueueState, id: string, now: number): QueueState {
  const it = q.items.find((i) => i.id === id);
  if (!it) throw new QueueError("unknown item " + id);
  if (it.status !== "DEAD") throw new QueueError(id + " is not dead");
  return { ...q, items: q.items.map((i) => (i.id === id ? { ...i, status: "PENDING", attempts: 0, availableAt: now, lastError: null } : i)) };
}

// Idempotent batch: applying the same opId twice returns the state unchanged.
export function applyOp(q: QueueState, opId: string, fn: (s: QueueState) => QueueState): { state: QueueState; applied: boolean } {
  if (!opId) throw new QueueError("opId is required");
  if (q.lastOpId === opId) return { state: q, applied: false };
  const next = { ...fn(q), lastOpId: opId };
  const problems = validateQueue(next);
  if (problems.length) throw new QueueError("op produced invalid queue: " + problems.join("; "));
  return { state: next, applied: true };
}

// File-backed idempotent op: load, apply, validate, atomic save. A throw leaves the previous file intact.
export function runQueueOpOnFile(path: string, opId: string, fn: (s: QueueState) => QueueState): { applied: boolean } {
  const cur = loadQueue(path);
  const r = applyOp(cur, opId, fn);
  if (r.applied) saveQueue(path, r.state);
  return { applied: r.applied };
}
