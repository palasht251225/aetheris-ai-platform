import { NextResponse } from "next/server";
import { isGeminiConfigured } from "@/lib/gemini";
import { isCloudinaryConfigured } from "@/lib/cloudinary-server";
import { isRedisConfigured } from "@/lib/rate-limit";
import { isAuthSecretConfigured } from "@/lib/auth";
import { isEncryptionConfigured } from "@/lib/security";
import { getPersistenceMode } from "@/lib/store";
import { getCacheStats } from "@/lib/cache";
import { getTelemetrySnapshot } from "@/lib/telemetry";

export const dynamic = "force-dynamic";

export async function GET() {
  const telemetry = getTelemetrySnapshot();
  const cache = getCacheStats();
  const persistence = getPersistenceMode();

  return NextResponse.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    subsystems: {
      database: {
        mode: persistence,
        configured: persistence === "postgres",
        detail:
          persistence === "postgres"
            ? "PostgreSQL / pgvector active"
            : "In-memory ledger + client localStorage (schema ready in supabase/schema.sql)",
      },
      redis: {
        mode: isRedisConfigured() ? "upstash-redis" : "memory-sliding-window",
        configured: isRedisConfigured(),
        detail: isRedisConfigured()
          ? "Distributed Upstash Redis rate limiting & cache active"
          : "In-process sliding-window rate limiter & LRU cache active",
      },
      gemini: {
        mode: isGeminiConfigured() ? "live-api" : "simulator-fallback",
        configured: isGeminiConfigured(),
        detail: isGeminiConfigured()
          ? "Gemini 1.5 Flash + gemini-embedding-001 live"
          : "Context-aware simulation & local 256-dim vector fallback active",
      },
      cloudinary: {
        mode: isCloudinaryConfigured() ? "signed-uploads" : "demo-edge-cdn",
        configured: isCloudinaryConfigured(),
        detail: isCloudinaryConfigured()
          ? "Signed direct-to-Cloudinary uploads enabled"
          : "Edge CDN URL transforms active (set API secret for signed bucket uploads)",
      },
      auth: {
        mode: isAuthSecretConfigured() ? "hmac-http-only-env" : "hmac-http-only-ephemeral",
        configured: isAuthSecretConfigured(),
        detail: "scrypt password hashing + HTTP-only HMAC-SHA256 session cookies",
      },
      billingWebhook: {
        mode: process.env.STRIPE_WEBHOOK_SECRET ? "hmac-verified" : "test-idempotent",
        configured: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
        detail: "Idempotent webhook handler at /api/webhooks/stripe",
      },
      encryption: {
        mode: isEncryptionConfigured() ? "aes-256-gcm-env" : "aes-256-gcm-ephemeral",
        configured: isEncryptionConfigured(),
        detail: "AES-256-GCM BYOK secret encryption + SSRF URL guard enabled",
      },
      observability: {
        mode: telemetry.otelConfigured || telemetry.sentryConfigured ? "external-export" : "structured-json",
        configured: telemetry.otelConfigured || telemetry.sentryConfigured,
        detail: "x-request-id middleware tracing + structured JSON logs + p50/p95 buffer",
      },
    },
    cache,
    telemetry,
  });
}
