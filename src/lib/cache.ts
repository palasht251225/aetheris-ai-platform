import { sha256Hex } from "@/lib/security";
import { isRedisConfigured } from "@/lib/rate-limit";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_MEMORY_ENTRIES = 200;
const globalCache = globalThis as unknown as {
  __aetherisCache?: Map<string, CacheEntry<unknown>>;
  __aetherisCacheStats?: { hits: number; misses: number };
};

const memoryCache = (globalCache.__aetherisCache ??= new Map<string, CacheEntry<unknown>>());
const stats = (globalCache.__aetherisCacheStats ??= { hits: 0, misses: 0 });

export function buildPromptCacheKey(namespace: string, payload: unknown): string {
  const normalized = JSON.stringify(payload);
  return `cache:${namespace}:${sha256Hex(normalized).slice(0, 24)}`;
}

export async function getCachedValue<T>(key: string): Promise<{ value: T | null; backend: "upstash-redis" | "memory-lru" }> {
  if (isRedisConfigured()) {
    try {
      const url = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, "");
      const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
      const res = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.result) {
          stats.hits += 1;
          return { value: JSON.parse(data.result) as T, backend: "upstash-redis" };
        }
        stats.misses += 1;
        return { value: null, backend: "upstash-redis" };
      }
    } catch {
      // fall through to memory cache
    }
  }

  const entry = memoryCache.get(key);
  if (!entry) {
    stats.misses += 1;
    return { value: null, backend: "memory-lru" };
  }
  if (entry.expiresAt < Date.now()) {
    memoryCache.delete(key);
    stats.misses += 1;
    return { value: null, backend: "memory-lru" };
  }

  // LRU touch
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  stats.hits += 1;
  return { value: entry.value as T, backend: "memory-lru" };
}

export async function setCachedValue<T>(key: string, value: T, ttlSeconds = 600): Promise<void> {
  if (isRedisConfigured()) {
    try {
      const url = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, "");
      const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
      await fetch(`${url}/set/${encodeURIComponent(key)}/${encodeURIComponent(JSON.stringify(value))}/EX/${ttlSeconds}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      return;
    } catch {
      // fall through
    }
  }

  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export function getCacheStats() {
  const total = stats.hits + stats.misses;
  return {
    hits: stats.hits,
    misses: stats.misses,
    hitRatePct: total > 0 ? Math.round((stats.hits / total) * 100) : 0,
    entries: memoryCache.size,
    backend: isRedisConfigured() ? "upstash-redis" : "memory-lru",
  };
}
