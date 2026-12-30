import crypto from "node:crypto";
import { cookies } from "next/headers";
import { hmacSha256, timingSafeEqualHex } from "@/lib/security";

export const SESSION_COOKIE_NAME = "aetheris_session";
const EPHEMERAL_AUTH_SECRET = crypto.randomBytes(32).toString("hex");

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  plan: "Free" | "Pro" | "Enterprise";
  role: "user" | "admin";
  exp: number; // Unix seconds
  isGuest?: boolean;
}

function getAuthSecret(): string {
  return process.env.AUTH_SECRET || EPHEMERAL_AUTH_SECRET;
}

export function isAuthSecretConfigured(): boolean {
  return Boolean(process.env.AUTH_SECRET || process.env.CLERK_SECRET_KEY);
}

/**
 * Hash password using Node's scrypt KDF with per-user random salt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return timingSafeEqualHex(derived, keyHex);
}

/**
 * Create a compact HMAC-SHA256 signed session token (no external JWT dep required).
 */
export function signSessionToken(payload: Omit<SessionPayload, "exp">, ttlSeconds = 60 * 60 * 24 * 7): string {
  const full: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(full)).toString("base64url");
  const sig = hmacSha256(body, getAuthSecret());
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = hmacSha256(body, getAuthSecret());
  if (!timingSafeEqualHex(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export const DEMO_GUEST_SESSION: SessionPayload = {
  userId: "demo-tenant",
  email: "demo@aetheris.ai",
  name: "Guest Explorer",
  plan: "Free",
  role: "user",
  exp: 0,
  isGuest: true,
};

/**
 * Resolve the current authenticated tenant from the HTTP-only session cookie,
 * falling back to an isolated guest demo tenant so public evaluators are never blocked.
 */
export function getServerSession(): SessionPayload {
  try {
    const token = cookies().get(SESSION_COOKIE_NAME)?.value;
    const verified = verifySessionToken(token);
    if (verified) return verified;
  } catch {
    // cookies() unavailable outside request context
  }
  return DEMO_GUEST_SESSION;
}
