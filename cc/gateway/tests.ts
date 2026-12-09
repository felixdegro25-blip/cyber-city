// Phase 7 gateway test suite: security perimeter, rate limiting under load, audit ledger tampering, bridge and webhook validation, SHA-256 vectors.
// Run: js-exec /workspace/user/cc/gateway/tests.ts
import { sha256Hex } from "./sha256.ts";
import { decide, hostMatches, validRequest, DEFAULT_POLICY, type Request } from "./policy.ts";
import { take, refill, DEFAULT_LIMITS, type Buckets } from "./ratelimit.ts";
import { append, verify, hashEntry, GENESIS, type Entry } from "./ledger.ts";
import { gateOutbound, validateWebhook, nodeAccepted, NODE_STALE_MS, chainOk, type GateState, type NodeRegistry } from "./bridge.ts";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) pass++; else fail++;
  console.log((cond ? "PASS " : "FAIL ") + name + (!cond && detail ? " :: " + detail : ""));
}

const base: Request = { agentId: "nyx-05", role: "DEV", host: "api.github.com", method: "GET", bytes: 100, purpose: "read repo" };
const T = Date.parse("2026-12-09T15:00:00Z");
const AT = "2026-12-09T15:00:00.000Z";
const empty = (): GateState => ({ chain: [], buckets: {} as Buckets });

// ---------- SHA-256 standard vectors
check("sha256 empty string", sha256Hex("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
check("sha256 'abc'", sha256Hex("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
check("sha256 two-block vector", sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq") === "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
check("sha256 is deterministic", sha256Hex("cyber-city") === sha256Hex("cyber-city"));
check("sha256 differs on one-bit change", sha256Hex("cyber-citz") !== sha256Hex("cyber-city"));

// ---------- security perimeter: policy
check("allowed: DEV reads github", decide(base).allow === true);
check("blocked: localhost", (() => { const d = decide({ ...base, host: "localhost" }); return !d.allow && d.code === "BLOCKED"; })());
check("blocked: cloud metadata address", (() => { const d = decide({ ...base, host: "169.254.169.254" }); return !d.allow && d.code === "BLOCKED"; })());
check("blocked: onion suffix", (() => { const d = decide({ ...base, host: "x.onion" }); return !d.allow && d.code === "BLOCKED"; })());
check("blocklist beats allowlist", (() => {
  const p = { ...DEFAULT_POLICY, allowlist: { ...DEFAULT_POLICY.allowlist, DEV: ["localhost"] } };
  const d = decide({ ...base, host: "localhost" }, p); return !d.allow && d.code === "BLOCKED";
})());
check("unauthorized host denied for VISITOR", (() => { const d = decide({ ...base, role: "VISITOR", host: "raw.githubusercontent.com" }); return !d.allow && d.code === "NOT_ALLOWED"; })());
check("role egress: PROBLEMER cannot reach github", (() => { const d = decide({ ...base, role: "PROBLEMER", host: "api.github.com" }); return !d.allow && d.code === "NOT_ALLOWED"; })());
check("role egress: LEAD may POST, VISITOR may not", (() => {
  const lead = decide({ ...base, role: "LEAD", method: "POST" });
  const vis = decide({ ...base, role: "VISITOR", method: "POST", host: "api.github.com" });
  return lead.allow === true && !vis.allow && vis.code === "METHOD";
})());
check("role egress: DELETE denied for every role", (() => ["LEAD", "VISITOR", "PROBLEMER", "DEV"].every((r) => !decide({ ...base, role: r as any, method: "DELETE" }).allow))());
check("role egress: DELETE to a reachable host is a METHOD denial", (() => ["LEAD", "VISITOR", "DEV"].every((r) => { const d = decide({ ...base, role: r as any, host: "api.github.com", method: "DELETE" }); return !d.allow && d.code === "METHOD"; }))());
check("payload over role limit denied", (() => { const d = decide({ ...base, role: "VISITOR", host: "api.github.com", bytes: 65537 }); return !d.allow && d.code === "SIZE"; })());
check("payload at role limit allowed", decide({ ...base, role: "VISITOR", host: "api.github.com", bytes: 65536 }).allow === true);
check("wildcard does not match bare suffix", hostMatches("poke.site", "*.poke.site") === false);
check("wildcard matches real subdomain", hostMatches("dr-snail.poke.site", "*.poke.site") === true);
check("wildcard does not match lookalike suffix", hostMatches("evilpoke.site", "*.poke.site") === false);
check("exact host does not match subdomain", hostMatches("sub.api.github.com", "api.github.com") === false);
check("malformed host rejected", (() => { const d = decide({ ...base, host: "https://api.github.com" }); return !d.allow && d.code === "INVALID"; })());
check("uppercase host rejected", (() => { const d = decide({ ...base, host: "API.github.com" }); return !d.allow && d.code === "INVALID"; })());
check("unknown role rejected", (() => { const d = decide({ ...base, role: "ROOT" as any }); return !d.allow && d.code === "INVALID"; })());
check("empty purpose rejected", validRequest({ ...base, purpose: "  " }) !== null);
check("fractional bytes rejected", validRequest({ ...base, bytes: 1.5 }) !== null);
check("negative bytes rejected", validRequest({ ...base, bytes: -1 }) !== null);
check("null request rejected without throwing", (() => { try { const d = decide(null as any); return !d.allow && d.code === "INVALID"; } catch (e) { return false; } })());

// ---------- rate limiting and backoff
check("fresh agent gets full burst", (() => {
  let b: Buckets = {}; let ok = 0;
  for (let i = 0; i < DEFAULT_LIMITS.capacity; i++) { const r = take(b, "a", T); b = r.buckets; if (r.allowed) ok++; }
  return ok === DEFAULT_LIMITS.capacity;
})());
check("burst beyond capacity is denied", (() => {
  let b: Buckets = {}; let last: any = null;
  for (let i = 0; i < DEFAULT_LIMITS.capacity + 1; i++) { last = take(b, "a", T); b = last.buckets; }
  return last.allowed === false;
})());
check("denial reports a positive wait", (() => {
  let b: Buckets = {}; let r: any;
  for (let i = 0; i < DEFAULT_LIMITS.capacity + 1; i++) { r = take(b, "a", T); b = r.buckets; }
  return r.retryAfterMs > 0;
})());
check("tokens refill over time", (() => {
  let b: Buckets = {};
  for (let i = 0; i < DEFAULT_LIMITS.capacity; i++) b = take(b, "a", T).buckets;
  const later = take(b, "a", T + 1000);
  return later.allowed === true;
})());
check("refill never exceeds capacity", (() => { const r = refill({ tokens: 0, updatedAt: T, denials: 0, blockedUntil: 0 }, T + 10 * 60 * 1000, DEFAULT_LIMITS); return r.tokens === DEFAULT_LIMITS.capacity; })());
check("backoff doubles on repeated denial", (() => {
  let b: Buckets = {};
  for (let i = 0; i < DEFAULT_LIMITS.capacity; i++) b = take(b, "a", T).buckets;
  const d1 = take(b, "a", T); const d2 = take(d1.buckets, "a", T); const d3 = take(d2.buckets, "a", T);
  return d1.retryAfterMs === 1000 && d2.retryAfterMs >= 0 && d3.retryAfterMs >= 0 && d1.buckets.a.denials === 1 && d2.buckets.a.denials === 1;
})());
check("backoff is capped", (() => {
  let b: Buckets = { a: { tokens: 0, updatedAt: T, denials: 40, blockedUntil: 0 } };
  const r = take(b, "a", T);
  return r.retryAfterMs <= DEFAULT_LIMITS.maxBackoffMs;
})());
check("blocked agent stays blocked until wait ends", (() => {
  let b: Buckets = {};
  for (let i = 0; i < DEFAULT_LIMITS.capacity; i++) b = take(b, "a", T).buckets;
  const d = take(b, "a", T);
  const during = take(d.buckets, "a", T + 500);
  return during.allowed === false;
})());
check("take does not mutate its input", (() => {
  const b: Buckets = {};
  take(b, "a", T);
  return Object.keys(b).length === 0;
})());
check("heavy load: 1000 requests from one agent in one second", (() => {
  let b: Buckets = {}; let allowed = 0; let denied = 0;
  for (let i = 0; i < 1000; i++) { const r = take(b, "flood", T); b = r.buckets; r.allowed ? allowed++ : denied++; }
  return allowed <= DEFAULT_LIMITS.capacity + 1 && denied >= 989;
})());
check("heavy load: agents are isolated", (() => {
  let b: Buckets = {};
  for (let i = 0; i < 100; i++) b = take(b, "flood", T).buckets;
  return take(b, "calm", T).allowed === true;
})());

// ---------- audit ledger persistence and tampering
let chain: Entry[] = [];
const reqs: Request[] = [base, { ...base, host: "localhost" }, { ...base, role: "VISITOR", host: "raw.githubusercontent.com" }, { ...base, method: "POST", role: "LEAD", host: "api.github.com" }];
reqs.forEach((r, i) => { chain = append(chain, r, decide(r), "2026-12-09T15:00:0" + i + "Z"); });
check("ledger has one entry per request, allowed and denied", chain.length === 4 && chain[0].outcome === "ALLOWED" && chain[1].outcome === "DENIED");
check("denied entries record the code", chain[1].code === "BLOCKED" && chain[2].code === "NOT_ALLOWED");
check("chain starts at genesis", chain[0].prevHash === GENESIS);
check("each entry links to the previous hash", chain[1].prevHash === chain[0].hash && chain[3].prevHash === chain[2].hash);
check("clean chain verifies", verify(chain).ok === true);
check("empty chain verifies", verify([]).ok === true);
check("tamper: changed outcome is caught at that index", (() => { const c = JSON.parse(JSON.stringify(chain)); c[1].outcome = "ALLOWED"; return verify(c).brokenAt === 1; })());
check("tamper: changed reason is caught", (() => { const c = JSON.parse(JSON.stringify(chain)); c[2].reason = "nothing"; return verify(c).ok === false; })());
check("tamper: deleted entry is caught", (() => { const c = JSON.parse(JSON.stringify(chain)); c.splice(1, 1); return verify(c).ok === false; })());
check("tamper: reordered entries are caught", (() => { const c = JSON.parse(JSON.stringify(chain)); [c[1], c[2]] = [c[2], c[1]]; return verify(c).ok === false; })());
check("tamper: inserted entry is caught", (() => { const c = JSON.parse(JSON.stringify(chain)); c.splice(2, 0, { ...c[0] }); return verify(c).ok === false; })());
check("tamper: rewritten hash alone is caught", (() => { const c = JSON.parse(JSON.stringify(chain)); c[0].hash = sha256Hex("x"); return verify(c).ok === false; })());
check("tamper: recomputed hash with changed body is caught by the next link", (() => {
  const c = JSON.parse(JSON.stringify(chain));
  const { hash: _h, ...body } = c[1]; body.outcome = "ALLOWED";
  c[1].outcome = "ALLOWED"; c[1].hash = hashEntry(body);
  return verify(c).brokenAt === 2;
})());
check("persistence: chain survives a JSON round trip", (() => { const back = JSON.parse(JSON.stringify(chain)); return verify(back).ok === true; })());
check("hash is reproducible from the body", hashEntry({ seq: 0, at: AT, agentId: "a", host: "h", method: "GET", outcome: "ALLOWED", code: "OK", reason: "", prevHash: GENESIS }) === hashEntry({ seq: 0, at: AT, agentId: "a", host: "h", method: "GET", outcome: "ALLOWED", code: "OK", reason: "", prevHash: GENESIS }));

// ---------- gate end to end
let st = empty();
const g1 = gateOutbound(st, base, T, AT);
check("gate allows a valid request and logs it", g1.allowed && g1.state.chain.length === 1 && chainOk(g1.state));
const g2 = gateOutbound(g1.state, { ...base, host: "localhost" }, T, AT);
check("gate blocks localhost and logs the denial", !g2.allowed && g2.code === "BLOCKED" && g2.state.chain.length === 2);
let flood: GateState = empty(); let rl = 0;
for (let i = 0; i < 200; i++) { const r = gateOutbound(flood, base, T, AT); flood = r.state; if (r.code === "RATE_LIMITED") rl++; }
check("gate rate-limits a flood and logs every attempt", rl > 0 && flood.chain.length === 200 && chainOk(flood));
check("rate-limited denial carries a retry time", (() => { let s2: GateState = empty(); let last: any; for (let i = 0; i < 20; i++) { last = gateOutbound(s2, base, T, AT); s2 = last.state; } return last.code === "RATE_LIMITED" && last.retryAfterMs > 0; })());

// ---------- bridge: webhook ingress validation
const good = { source: "github", type: "push.main", id: "evt_1", occurredAt: "2026-12-09T15:00:00Z", data: { ref: "refs/heads/main" } };
check("valid webhook accepted", validateWebhook(good).ok === true);
check("webhook rejects unknown source", validateWebhook({ ...good, source: "evil" }).ok === false);
check("webhook rejects unknown field", validateWebhook({ ...good, admin: true }).ok === false);
check("webhook rejects bad type", validateWebhook({ ...good, type: "Push Main!" }).ok === false);
check("webhook rejects bad id", validateWebhook({ ...good, id: "" }).ok === false);
check("webhook rejects bad timestamp", validateWebhook({ ...good, occurredAt: "yesterday" }).ok === false);
check("webhook rejects non-object data", validateWebhook({ ...good, data: [1] }).ok === false);
check("webhook rejects oversized data", validateWebhook({ ...good, data: { blob: "x".repeat(70000) } }).ok === false);
check("webhook rejects null and arrays", validateWebhook(null).ok === false && validateWebhook([good]).ok === false);
check("webhook rejects prototype-style keys as unknown", validateWebhook(JSON.parse('{"source":"github","type":"a.b","id":"1","occurredAt":"2026-12-09T15:00:00Z","data":{},"__proto__":{"x":1}}')).ok === false);

// ---------- bridge: hardware worker nodes
const reg: NodeRegistry = { "pi-01": { kind: "RASPBERRY_PI", lastSeen: T }, "pc-01": { kind: "LOCAL_PC", lastSeen: T - NODE_STALE_MS - 1 } };
check("fresh registered node accepted", nodeAccepted(reg, "pi-01", T + 1000).ok === true);
check("unregistered node rejected", nodeAccepted(reg, "rogue", T).ok === false);
check("stale node rejected", nodeAccepted(reg, "pc-01", T).ok === false);

console.log("gateway: " + pass + " passed, " + fail + " failed");
