import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth";
import {
  applyCreditLedger,
  getOrCreateUserAccount,
  getPersistenceMode,
  getUserLedger,
} from "@/lib/store";
import { INITIAL_USER_SUBSCRIPTION } from "@/lib/mockData";

export async function GET() {
  const session = getServerSession();
  const account = getOrCreateUserAccount(session.userId);
  const ledger = getUserLedger(account.id, 15);

  return NextResponse.json({
    success: true,
    persistenceMode: getPersistenceMode(),
    subscription: {
      plan: account.plan,
      creditsRemaining: account.creditsBalance,
      creditsTotal: account.creditsTotal,
      monthlyRenewalDate: account.monthlyRenewalDate,
      activeFeatures: INITIAL_USER_SUBSCRIPTION.activeFeatures,
    },
    ledger,
  });
}

export async function POST(req: NextRequest) {
  try {
    const session = getServerSession();
    const body = await req.json();
    const { action, amount, plan, idempotencyKey } = body;
    const idemKey =
      idempotencyKey ||
      req.headers.get("x-idempotency-key") ||
      `api-${action}-${session.userId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (action === "refill") {
      const creditsToAdd = Math.max(1, Math.min(50_000, Number(amount) || 100));
      const res = applyCreditLedger({
        userId: session.userId,
        delta: creditsToAdd,
        reason: "refill",
        idempotencyKey: idemKey,
      });

      return NextResponse.json({
        success: res.ok,
        idempotentReplay: res.idempotentReplay,
        message: `Successfully added ${creditsToAdd} credits to your ledger.`,
        creditsAdded: creditsToAdd,
        balanceAfter: res.balanceAfter,
        persistenceMode: getPersistenceMode(),
      });
    }

    if (action === "spend") {
      const cost = Math.max(1, Math.min(1000, Number(amount) || 1));
      const res = applyCreditLedger({
        userId: session.userId,
        delta: -cost,
        reason: "generation",
        idempotencyKey: idemKey,
      });
      if (!res.ok) {
        return NextResponse.json({ error: res.error || "Insufficient credits" }, { status: 402 });
      }
      return NextResponse.json({
        success: true,
        idempotentReplay: res.idempotentReplay,
        balanceAfter: res.balanceAfter,
      });
    }

    if (action === "upgrade") {
      const targetPlan = (["Free", "Pro", "Enterprise"].includes(plan) ? plan : "Pro") as
        | "Free"
        | "Pro"
        | "Enterprise";
      const bonus = targetPlan === "Enterprise" ? 5000 : targetPlan === "Pro" ? 1000 : 100;
      const res = applyCreditLedger({
        userId: session.userId,
        delta: bonus,
        reason: "upgrade",
        idempotencyKey: idemKey,
        upgradePlan: targetPlan,
      });

      return NextResponse.json({
        success: res.ok,
        idempotentReplay: res.idempotentReplay,
        message: `Upgraded to ${targetPlan} plan successfully!`,
        plan: targetPlan,
        newCredits: res.balanceAfter,
        persistenceMode: getPersistenceMode(),
      });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Operation failed" }, { status: 500 });
  }
}
