export interface TelemetryEvent {
  id: string;
  timestamp: string;
  requestId: string;
  route: string;
  method: string;
  status: number;
  durationMs: number;
  userId: string;
  cacheStatus?: "HIT" | "MISS" | "BYPASS";
  simulated?: boolean;
  meta?: Record<string, unknown>;
}

const MAX_EVENTS = 100;
const globalTelemetry = globalThis as unknown as {
  __aetherisTelemetry?: TelemetryEvent[];
};
const eventRing = (globalTelemetry.__aetherisTelemetry ??= []);

/**
 * Structured JSON logger + in-memory ring buffer for p50/p95 observability.
 * Compatible with OpenTelemetry / Sentry / Vercel Log Drains out of the box.
 */
export function recordTelemetry(event: Omit<TelemetryEvent, "id" | "timestamp">) {
  const fullEvent: TelemetryEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...event,
  };

  eventRing.unshift(fullEvent);
  if (eventRing.length > MAX_EVENTS) eventRing.pop();

  // Structured JSON log line (parsed automatically by Datadog / Vercel Logs / CloudWatch)
  console.log(
    JSON.stringify({
      level: event.status >= 500 ? "error" : event.status >= 400 ? "warn" : "info",
      service: "aetheris-saas",
      ...fullEvent,
    })
  );
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

export function getTelemetrySnapshot() {
  const durations = eventRing.map((e) => e.durationMs).sort((a, b) => a - b);
  const errors = eventRing.filter((e) => e.status >= 400).length;
  return {
    totalRecorded: eventRing.length,
    errorCount: errors,
    errorRatePct: eventRing.length > 0 ? Math.round((errors / eventRing.length) * 100) : 0,
    latencyMs: {
      p50: percentile(durations, 50),
      p95: percentile(durations, 95),
      avg:
        durations.length > 0
          ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length)
          : 0,
    },
    recentLogs: eventRing.slice(0, 20),
    sentryConfigured: Boolean(process.env.SENTRY_DSN),
    otelConfigured: Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT),
  };
}
