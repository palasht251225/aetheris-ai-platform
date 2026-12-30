import { NextRequest, NextResponse } from "next/server";
import { hmacSha256, timingSafeEqualHex } from "@/lib/security";
import { applyCreditLedger, claimWebhookEvent } from "@/lib/store";
import { recordTelemetry } from "@/lib/telemetry";

/**
 * Stripe Webhook Handler with HMAC-SHA256 signature verification & idempotency guard.
 * Prevents spoofed requests and replayed webhook double-crediting.
 */
export async function POST(req: NextRequest) {
  const start = Date.now();
  const requestId = req.headers.get("x-request-id") || crypto.randomUUID();
  const rawBody = await req.text();
  const sigHeader = req.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  // Enforce HMAC-SHA256 signature check whenever STRIPE_WEBHOOK_SECRET is configured
  if (webhookSecret) {
    if (!sigHeader) {
      return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
    }
    const parts = Object.fromEntries(
      sigHeader.split(",").map((kv) => {
        const [k, v] = kv.split("=");
        return [k.trim(), (v || "").trim()];
      })
    );
    const timestamp = parts.t;
    const signature = parts.v1;
    if (!timestamp || !signature) {
      return NextResponse.json({ error: "Malformed stripe-signature header" }, { status: 400 });
    }

    const signedPayload = `${timestamp}.${rawBody}`;
    const expected = hmacSha256(signedPayload, webhookSecret);
    if (!timingSafeEqualHex(signature, expected)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON webhook payload" }, { status: 400 });
  }

  const eventId = event?.id;
  const eventType = event?.type || "unknown";
  if (!eventId) {
    return NextResponse.json({ error: "Missing event.id for idempotency" }, { status: 400 });
  }

  // Idempotency check: ignore replayed events
  const isNew = claimWebhookEvent(eventId, eventType);
  if (!isNew) {
    return NextResponse.json({ received: true, idempotentReplay: true, eventId });
  }

  let ledgerResult = null;
  if (eventType === "checkout.session.completed" || eventType === "invoice.paid") {
    const obj = event.data?.object || {};
    const userId = obj.metadata?.userId || "demo-tenant";
    const credits = Number(obj.metadata?.credits || 500);
    const plan = obj.metadata?.plan as "Free" | "Pro" | "Enterprise" | undefined;

    ledgerResult = applyCreditLedger({
      userId,
      delta: credits,
      reason: plan ? "upgrade" : "refill",
      idempotencyKey: `stripe:${eventId}`,
      referenceId: eventId,
      upgradePlan: plan,
    });
  }

  recordTelemetry({
    requestId,
    route: "/api/webhooks/stripe",
    method: "POST",
    status: 200,
    durationMs: Date.now() - start,
    userId: "webhook-stripe",
    meta: { eventType, signatureVerified: Boolean(webhookSecret) },
  });

  return NextResponse.json({
    received: true,
    idempotentReplay: false,
    signatureVerified: Boolean(webhookSecret),
    eventType,
    ledger: ledgerResult,
  });
}
