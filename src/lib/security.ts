import crypto from "node:crypto";

const PRIVATE_IPV4_RANGES = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./, // AWS/GCP/Azure metadata endpoint
  /^0\./,
  /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./, // CGNAT
  /^172\.(1[6-9]|2\d|3[0-1])\./,
];

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.internal",
  "ip6-localhost",
  "ip6-loopback",
]);

/**
 * SSRF Protection: Validate that a user-supplied remote URL is public HTTP(S)
 * and does not target loopback, link-local metadata, or private RFC1918 networks.
 */
export function assertSafeRemoteUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid remote URL format");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Disallowed URL protocol: ${parsed.protocol}`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || BLOCKED_HOSTNAMES.has(host)) {
    throw new Error("Access to local or internal hostnames is blocked (SSRF protection)");
  }

  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    throw new Error("Access to internal DNS suffixes is blocked (SSRF protection)");
  }

  // Block IPv6 loopback/private/link-local literals
  if (host === "::1" || host === "::" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd")) {
    throw new Error("Access to private IPv6 addresses is blocked (SSRF protection)");
  }

  // Block IPv4 private/metadata literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    for (const pattern of PRIVATE_IPV4_RANGES) {
      if (pattern.test(host)) {
        throw new Error(`Access to private/metadata IP (${host}) is blocked (SSRF protection)`);
      }
    }
  }

  return parsed;
}

const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString("hex");

function getDerivedKey(): Buffer {
  const secret = process.env.ENCRYPTION_KEY || process.env.AUTH_SECRET || EPHEMERAL_FALLBACK_KEY;
  return crypto.createHash("sha256").update(secret).digest();
}

export function isEncryptionConfigured(): boolean {
  return Boolean(process.env.ENCRYPTION_KEY || process.env.AUTH_SECRET);
}

/**
 * Encrypt sensitive secrets (e.g., BYOK API keys) at rest using AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  const key = getDerivedKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

/**
 * Decrypt AES-256-GCM encrypted payload produced by encryptSecret().
 */
export function decryptSecret(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 3) throw new Error("Invalid encrypted payload format");
  const [ivB64, tagB64, dataB64] = parts;
  const key = getDerivedKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * HMAC-SHA256 signing & constant-time verification.
 */
export function hmacSha256(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("hex");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}
