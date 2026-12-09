// API Bridge: the only path from the city to the outside. Every outbound call passes the Exit Gate (policy),
// the per-agent rate limit, and the D7 audit ledger, in that order. Inbound webhooks and hardware node messages are validated before use.
import { decide, type Request, type Policy, DEFAULT_POLICY } from "./policy.ts";
import { take, type Buckets, type BucketCfg, DEFAULT_LIMITS } from "./ratelimit.ts";
import { append, verify, type Entry } from "./ledger.ts";

export interface GateState { chain: Entry[]; buckets: Buckets; }

export interface DispatchResult {
  allowed: boolean;
  code: string;          // "OK" or a denial code: BLOCKED, NOT_ALLOWED, METHOD, SIZE, INVALID, RATE_LIMITED
  reason: string;
  retryAfterMs: number;
  state: GateState;
}

// Pure gate: decides one outbound request and records it. Denied requests are logged too, so tampering or abuse is visible.
export function gateOutbound(st: GateState, req: Request, now: number, at: string, policy: Policy = DEFAULT_POLICY, limits: BucketCfg = DEFAULT_LIMITS): DispatchResult {
  const rl = take(st.buckets, req && typeof req.agentId === "string" ? req.agentId : "?", now, limits);
  if (!rl.allowed) {
    const decision = { allow: false as const, code: "RATE_LIMITED" as const, reason: "rate limit, retry in " + rl.retryAfterMs + " ms" };
    const chain = append(st.chain, req, decision, at);
    return { allowed: false, code: "RATE_LIMITED", reason: decision.reason, retryAfterMs: rl.retryAfterMs, state: { chain, buckets: rl.buckets } };
  }
  const d = decide(req, policy);
  const chain = append(st.chain, req, d, at);
  if (!d.allow) return { allowed: false, code: d.code, reason: d.reason, retryAfterMs: 0, state: { chain, buckets: rl.buckets } };
  return { allowed: true, code: "OK", reason: "", retryAfterMs: 0, state: { chain, buckets: rl.buckets } };
}

// Webhook ingress: strict validation before anything is trusted. Unknown fields and wrong types are rejected.
export interface WebhookEvent { source: string; type: string; id: string; occurredAt: string; data: Record<string, unknown>; }
const SOURCES = ["github", "poke", "vercel", "netlify", "supabase", "hardware"];
const TYPE_RE = /^[a-z]+(\.[a-z_]+)*$/;

export function validateWebhook(x: any): { ok: true; event: WebhookEvent } | { ok: false; reason: string } {
  if (!x || typeof x !== "object" || Array.isArray(x)) return { ok: false, reason: "payload is not an object" };
  const allowed = ["source", "type", "id", "occurredAt", "data"];
  for (const k of Object.keys(x)) if (allowed.indexOf(k) === -1) return { ok: false, reason: "unknown field " + k };
  if (typeof x.source !== "string" || SOURCES.indexOf(x.source) === -1) return { ok: false, reason: "unknown source" };
  if (typeof x.type !== "string" || !TYPE_RE.test(x.type)) return { ok: false, reason: "type must look like 'a.b_c'" };
  if (typeof x.id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(x.id)) return { ok: false, reason: "id is missing or malformed" };
  if (typeof x.occurredAt !== "string" || isNaN(Date.parse(x.occurredAt))) return { ok: false, reason: "occurredAt is not a valid timestamp" };
  if (!x.data || typeof x.data !== "object" || Array.isArray(x.data)) return { ok: false, reason: "data must be an object" };
  if (JSON.stringify(x.data).length > 65536) return { ok: false, reason: "data exceeds 64 KiB" };
  return { ok: true, event: { source: x.source, type: x.type, id: x.id, occurredAt: x.occurredAt, data: x.data } };
}

// Hardware worker node (Raspberry Pi / local PC) messages. Node must be registered and the heartbeat must be fresh.
export interface NodeRegistry { [nodeId: string]: { kind: "RASPBERRY_PI" | "LOCAL_PC"; lastSeen: number; }; }
export const NODE_STALE_MS = 2 * 60 * 1000;

export function nodeAccepted(reg: NodeRegistry, nodeId: string, now: number): { ok: boolean; reason: string } {
  const n = reg[nodeId];
  if (!n) return { ok: false, reason: "unknown node " + nodeId };
  if (now - n.lastSeen > NODE_STALE_MS) return { ok: false, reason: "node " + nodeId + " is stale" };
  return { ok: true, reason: "" };
}

export function chainOk(st: GateState): boolean { return verify(st.chain).ok; }
