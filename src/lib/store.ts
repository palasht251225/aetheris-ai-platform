import { hashPassword } from "@/lib/auth";
import { encryptSecret } from "@/lib/security";

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: "user" | "admin";
  plan: "Free" | "Pro" | "Enterprise";
  creditsBalance: number;
  creditsTotal: number;
  monthlyRenewalDate: string;
  encryptedGeminiKey?: string;
  createdAt: string;
}

export interface CreditLedgerEntry {
  id: string;
  userId: string;
  delta: number;
  reason: "generation" | "chat" | "vision" | "rag_query" | "refill" | "upgrade" | "refund";
  idempotencyKey: string;
  referenceId?: string;
  balanceAfter: number;
  createdAt: string;
}

interface StoreState {
  users: Map<string, StoredUser>;
  usersByEmail: Map<string, string>;
  ledger: CreditLedgerEntry[];
  processedLedgerKeys: Set<string>;
  processedWebhooks: Map<string, { eventType: string; processedAt: string }>;
}

const globalStore = globalThis as unknown as { __aetherisDb?: StoreState };

function initStore(): StoreState {
  const users = new Map<string, StoredUser>();
  const usersByEmail = new Map<string, string>();

  const demoUser: StoredUser = {
    id: "demo-tenant",
    email: "demo@aetheris.ai",
    name: "Guest Explorer",
    passwordHash: hashPassword("demo-readonly-account"),
    role: "user",
    plan: "Free",
    creditsBalance: 85,
    creditsTotal: 100,
    monthlyRenewalDate: "Jan 30, 2027",
    createdAt: new Date().toISOString(),
  };

  users.set(demoUser.id, demoUser);
  usersByEmail.set(demoUser.email.toLowerCase(), demoUser.id);

  return {
    users,
    usersByEmail,
    ledger: [
      {
        id: "led-seed-1",
        userId: "demo-tenant",
        delta: 100,
        reason: "refill",
        idempotencyKey: "seed-starter-grant",
        balanceAfter: 100,
        createdAt: new Date(Date.now() - 86_400_000 * 3).toISOString(),
      },
      {
        id: "led-seed-2",
        userId: "demo-tenant",
        delta: -15,
        reason: "generation",
        idempotencyKey: "seed-initial-usage",
        balanceAfter: 85,
        createdAt: new Date(Date.now() - 86_400_000).toISOString(),
      },
    ],
    processedLedgerKeys: new Set(["seed-starter-grant", "seed-initial-usage"]),
    processedWebhooks: new Map(),
  };
}

const db = (globalStore.__aetherisDb ??= initStore());

export function isPostgresConfigured(): boolean {
  return Boolean(
    process.env.DATABASE_URL ||
      (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

export function getPersistenceMode(): "postgres" | "memory-demo" {
  return isPostgresConfigured() ? "postgres" : "memory-demo";
}

export function findUserByEmail(email: string): StoredUser | null {
  const id = db.usersByEmail.get(email.toLowerCase().trim());
  return id ? db.users.get(id) ?? null : null;
}

export function getOrCreateUserAccount(userId: string): StoredUser {
  const existing = db.users.get(userId);
  if (existing) return existing;
  return db.users.get("demo-tenant")!;
}

export function createUserAccount(params: {
  email: string;
  name: string;
  password: string;
}): StoredUser {
  const normalized = params.email.toLowerCase().trim();
  if (db.usersByEmail.has(normalized)) {
    throw new Error("An account with this email already exists.");
  }

  const user: StoredUser = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email: normalized,
    name: params.name.trim(),
    passwordHash: hashPassword(params.password),
    role: "user",
    plan: "Free",
    creditsBalance: 100,
    creditsTotal: 100,
    monthlyRenewalDate: "Jan 30, 2027",
    createdAt: new Date().toISOString(),
  };

  db.users.set(user.id, user);
  db.usersByEmail.set(normalized, user.id);
  db.ledger.unshift({
    id: `led-${Date.now()}`,
    userId: user.id,
    delta: 100,
    reason: "refill",
    idempotencyKey: `welcome-${user.id}`,
    balanceAfter: 100,
    createdAt: new Date().toISOString(),
  });
  db.processedLedgerKeys.add(`welcome-${user.id}`);
  return user;
}

export function saveEncryptedUserKey(userId: string, apiKey: string): void {
  const user = getOrCreateUserAccount(userId);
  user.encryptedGeminiKey = encryptSecret(apiKey);
}

/**
 * Atomic, idempotent credit mutation mirroring PostgreSQL `debit_credits()` in schema.sql.
 */
export function applyCreditLedger(params: {
  userId: string;
  delta: number;
  reason: CreditLedgerEntry["reason"];
  idempotencyKey: string;
  referenceId?: string;
  upgradePlan?: "Free" | "Pro" | "Enterprise";
}): { ok: boolean; balanceAfter: number; idempotentReplay: boolean; error?: string } {
  const user = getOrCreateUserAccount(params.userId);

  if (db.processedLedgerKeys.has(params.idempotencyKey)) {
    return {
      ok: true,
      balanceAfter: user.creditsBalance,
      idempotentReplay: true,
    };
  }

  if (params.delta < 0 && user.creditsBalance + params.delta < 0) {
    return {
      ok: false,
      balanceAfter: user.creditsBalance,
      idempotentReplay: false,
      error: "Insufficient credits",
    };
  }

  user.creditsBalance += params.delta;
  if (params.delta > 0) user.creditsTotal += params.delta;
  if (params.upgradePlan) user.plan = params.upgradePlan;

  const entry: CreditLedgerEntry = {
    id: `led-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: user.id,
    delta: params.delta,
    reason: params.reason,
    idempotencyKey: params.idempotencyKey,
    referenceId: params.referenceId,
    balanceAfter: user.creditsBalance,
    createdAt: new Date().toISOString(),
  };

  db.ledger.unshift(entry);
  if (db.ledger.length > 200) db.ledger.pop();
  db.processedLedgerKeys.add(params.idempotencyKey);

  return {
    ok: true,
    balanceAfter: user.creditsBalance,
    idempotentReplay: false,
  };
}

export function getUserLedger(userId: string, limit = 15): CreditLedgerEntry[] {
  return db.ledger.filter((e) => e.userId === userId).slice(0, limit);
}

/**
 * Webhook idempotency guard: returns true if event is new, false if already processed.
 */
export function claimWebhookEvent(eventId: string, eventType: string): boolean {
  if (db.processedWebhooks.has(eventId)) return false;
  db.processedWebhooks.set(eventId, { eventType, processedAt: new Date().toISOString() });
  return true;
}
