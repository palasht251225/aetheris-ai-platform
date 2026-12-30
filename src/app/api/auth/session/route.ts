import { NextResponse } from "next/server";
import { getServerSession, isAuthSecretConfigured } from "@/lib/auth";
import { getOrCreateUserAccount, getPersistenceMode } from "@/lib/store";

export async function GET() {
  const session = getServerSession();
  const account = getOrCreateUserAccount(session.userId);
  return NextResponse.json({
    success: true,
    authenticated: !session.isGuest,
    user: {
      id: account.id,
      email: account.email,
      name: account.name,
      plan: account.plan,
      role: account.role,
      creditsBalance: account.creditsBalance,
    },
    authConfigured: isAuthSecretConfigured(),
    persistenceMode: getPersistenceMode(),
  });
}
