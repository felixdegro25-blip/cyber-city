// WWW Exit Gate policy. Every outbound request by an agent passes here before it can leave the city.
// Pure: no network, no clock reads except the one passed in. D7 (Military/Security) owns the rules.
export type Role = "LEAD" | "VISITOR" | "PROBLEMER" | "DEV";

export interface Request {
  agentId: string;
  role: Role;
  host: string;          // destination host, lowercase, no scheme or port
  method: "GET" | "POST" | "PUT" | "DELETE";
  bytes: number;         // outbound payload size
  purpose: string;       // free-text reason, required
}

export interface Policy {
  allowlist: Record<Role, string[]>;     // hosts each role may reach (exact, or "*.suffix")
  blocklist: string[];                   // hosts never reachable, overrides allowlist
  methods: Record<Role, Request["method"][]>;
  maxBytes: Record<Role, number>;
}

export const DEFAULT_POLICY: Policy = {
  allowlist: {
    LEAD: ["api.github.com", "*.poke.site"],
    VISITOR: ["api.github.com"],
    PROBLEMER: ["*.poke.site"],
    DEV: ["api.github.com", "raw.githubusercontent.com"],
  },
  blocklist: ["localhost", "127.0.0.1", "169.254.169.254", "*.onion"],
  methods: {
    LEAD: ["GET", "POST", "PUT"],
    VISITOR: ["GET"],
    PROBLEMER: ["GET"],
    DEV: ["GET"],
  },
  maxBytes: { LEAD: 1000000, VISITOR: 65536, PROBLEMER: 65536, DEV: 262144 },
};

export type Decision = { allow: true } | { allow: false; reason: string; code: "BLOCKED" | "NOT_ALLOWED" | "METHOD" | "SIZE" | "INVALID" };

// Matches a host against an exact name or a "*.suffix" pattern. The wildcard must match a real subdomain, not the bare suffix.
export function hostMatches(host: string, pattern: string): boolean {
  if (pattern.startsWith("*.")) {
    const suffix = pattern.slice(1); // ".poke.site"
    return host.length > suffix.length && host.endsWith(suffix);
  }
  return host === pattern;
}

export function validRequest(r: Request): string | null {
  if (!r || typeof r !== "object") return "request is not an object";
  if (typeof r.agentId !== "string" || !r.agentId) return "agentId is required";
  if (["LEAD", "VISITOR", "PROBLEMER", "DEV"].indexOf(r.role) === -1) return "unknown role";
  if (typeof r.host !== "string" || !/^[a-z0-9.-]+$/.test(r.host)) return "host must be a plain lowercase hostname";
  if (["GET", "POST", "PUT", "DELETE"].indexOf(r.method) === -1) return "unknown method";
  if (typeof r.bytes !== "number" || !isFinite(r.bytes) || r.bytes < 0 || Math.floor(r.bytes) !== r.bytes) return "bytes must be a non-negative integer";
  if (typeof r.purpose !== "string" || !r.purpose.trim()) return "purpose is required";
  return null;
}

// The gate decision. Order matters: blocklist first, then allowlist, then method, then size.
export function decide(r: Request, p: Policy = DEFAULT_POLICY): Decision {
  const bad = validRequest(r);
  if (bad) return { allow: false, reason: bad, code: "INVALID" };
  if (p.blocklist.some((b) => hostMatches(r.host, b))) return { allow: false, reason: r.host + " is on the blocklist", code: "BLOCKED" };
  const allowed = (p.allowlist[r.role] ?? []).some((a) => hostMatches(r.host, a));
  if (!allowed) return { allow: false, reason: r.role + " may not reach " + r.host, code: "NOT_ALLOWED" };
  if ((p.methods[r.role] ?? []).indexOf(r.method) === -1) return { allow: false, reason: r.role + " may not use " + r.method, code: "METHOD" };
  if (r.bytes > (p.maxBytes[r.role] ?? 0)) return { allow: false, reason: "payload " + r.bytes + " bytes exceeds the " + r.role + " limit", code: "SIZE" };
  return { allow: true };
}
