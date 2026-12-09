// Token bucket per agent. Each agent gets `capacity` tokens and refills at `perSecond`.
// Backoff: a denied request reports how long to wait, and repeated denials double that wait up to a cap.
export interface BucketCfg { capacity: number; perSecond: number; maxBackoffMs: number; }
export const DEFAULT_LIMITS: BucketCfg = { capacity: 10, perSecond: 1, maxBackoffMs: 60000 };

export interface Bucket { tokens: number; updatedAt: number; denials: number; blockedUntil: number; }
export type Buckets = Record<string, Bucket>;

export function refill(b: Bucket, now: number, cfg: BucketCfg): Bucket {
  const elapsed = Math.max(0, now - b.updatedAt) / 1000;
  return { ...b, tokens: Math.min(cfg.capacity, b.tokens + elapsed * cfg.perSecond), updatedAt: now };
}

// Returns the new buckets and whether the request may proceed. Pure: the input is not changed.
export function take(buckets: Buckets, agent: string, now: number, cfg: BucketCfg = DEFAULT_LIMITS): { buckets: Buckets; allowed: boolean; retryAfterMs: number } {
  const cur: Bucket = buckets[agent] ?? { tokens: cfg.capacity, updatedAt: now, denials: 0, blockedUntil: 0 };
  if (now < cur.blockedUntil) {
    return { buckets: { ...buckets, [agent]: { ...cur } }, allowed: false, retryAfterMs: cur.blockedUntil - now };
  }
  const r = refill(cur, now, cfg);
  if (r.tokens >= 1) {
    return { buckets: { ...buckets, [agent]: { ...r, tokens: r.tokens - 1, denials: 0, blockedUntil: 0 } }, allowed: true, retryAfterMs: 0 };
  }
  const denials = cur.denials + 1;
  const wait = Math.min(cfg.maxBackoffMs, 1000 * Math.pow(2, denials - 1));
  const next: Bucket = { ...r, denials, blockedUntil: now + wait };
  return { buckets: { ...buckets, [agent]: next }, allowed: false, retryAfterMs: wait };
}
