export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // Unix seconds
  backend: "upstash-redis" | "memory-sliding-window";
}

const PLAN_LIMITS_PER_MIN: Record<string, number> = {
  Free: 20,
  Pro: 120,
  Enterprise: 300,
};

const WINDOW_MS = 60_000;

// Bounded in-memory sliding-window timestamp log (fallback when Upstash Redis isn't configured)
const globalStore = globalThis as unknown as {
  __aetherisRateLimits?: Map<string, number[]>;
};
const memoryBuckets = (globalStore.__aetherisRateLimits ??= new Map<string, number[]>());

export function isRedisConfigured(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

/**
 * Sliding-window rate limiter supporting Upstash Redis REST (distributed across serverless
 * instances) with seamless in-memory fallback for zero-config deployments.
 */
export async function checkRateLimit(params: {
  key: string;
  plan?: string;
  customLimit?: number;
}): Promise<RateLimitResult> {
  const limit = params.customLimit ?? PLAN_LIMITS_PER_MIN[params.plan || "Free"] ?? 20;
  const nowMs = Date.now();
  const windowStart = nowMs - WINDOW_MS;
  const resetAt = Math.ceil((nowMs + WINDOW_MS) / 1000);

  if (isRedisConfigured()) {
    try {
      const url = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, "");
      const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
      const redisKey = `rl:${params.key}`;
      const member = `${nowMs}-${Math.random().toString(36).slice(2, 7)}`;

      // Atomic pipeline: prune old timestamps, add current, count window, set TTL
      const res = await fetch(`${url}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["ZREMRANGEBYSCORE", redisKey, 0, windowStart],
          ["ZADD", redisKey, nowMs, member],
          ["ZCARD", redisKey],
          ["PEXPIRE", redisKey, WINDOW_MS],
        ]),
      });

      if (res.ok) {
        const data = (await res.json()) as { result: number }[];
        const count = Number(data?.[2]?.result ?? 1);
        return {
          allowed: count <= limit,
          limit,
          remaining: Math.max(0, limit - count),
          resetAt,
          backend: "upstash-redis",
        };
      }
    } catch (err: any) {
      console.warn("Upstash Redis rate-limit fallback:", err?.message);
    }
  }

  // Local sliding-window timestamp log
  const timestamps = (memoryBuckets.get(params.key) || []).filter((t) => t > windowStart);
  timestamps.push(nowMs);
  memoryBuckets.set(params.key, timestamps);

  // Prevent unbounded growth
  if (memoryBuckets.size > 1000) {
    const oldestKey = memoryBuckets.keys().next().value;
    if (oldestKey) memoryBuckets.delete(oldestKey);
  }

  return {
    allowed: timestamps.length <= limit,
    limit,
    remaining: Math.max(0, limit - timestamps.length),
    resetAt,
    backend: "memory-sliding-window",
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(result.resetAt),
    "X-RateLimit-Backend": result.backend,
  };
}

export function getClientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "127.0.0.1";
}
