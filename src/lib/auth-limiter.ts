import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

export const AUTH_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const LOGIN_MAX_FAILURES = 5;
export const SIGNUP_MAX_ATTEMPTS = 10;

let lastPruneAt = 0;

/**
 * One-way pseudonym for any rate-limit identity. The raw value (IP address,
 * email, or a combination) is never written to the database: limiter rows only
 * ever store this hash, which is stable for the same input so limiting
 * behaviour is unchanged. The fixed prefix keeps these digests from being
 * confused with hashes produced for any other purpose.
 */
export function limiterIdentity(...parts: string[]): string {
  return createHash("sha256")
    .update(`rocourse-rate-limit:v1\u0000${parts.join("\u0000")}`)
    .digest("hex");
}

/**
 * Trusted, pseudonymized client identity used as a rate-limit key.
 *
 * The underlying address is resolved from CF-Connecting-IP when present (set
 * by Cloudflare at the edge, not spoofable by the client), then x-real-ip (set
 * by the edge proxy, so not spoofable by the client), then the rightmost
 * x-forwarded-for entry, which is the one appended by the nearest trusted
 * proxy. The leftmost entry is client-supplied and must never be trusted.
 *
 * The resolved address is immediately hashed (see `limiterIdentity`) so the
 * raw IP is never stored; callers only ever see the pseudonym. Same address
 * still maps to the same key, so the limiter is unaffected.
 */
export function trustedIp(headers: { get(name: string): string | null }): string {
  return limiterIdentity("ip", rawTrustedIp(headers));
}

/** The resolved client address, before pseudonymization. Internal only. */
function rawTrustedIp(headers: { get(name: string): string | null }): string {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) return last;
  }
  // On Vercel x-real-ip is always set; behind Cloudflare cf-connecting-ip is
  // always set, so "unknown" only surfaces in local/dev where there's no
  // proxy. It's a shared bucket then, which merely throttles local traffic
  // together — not a real risk.
  return "unknown";
}

/** Best-effort pseudonymized client identity from a web Request. */
export function clientIp(request: Request): string {
  return trustedIp(request.headers);
}

/** True when the key has already reached its attempt cap within the window. */
export async function isRateLimited(key: string, max: number): Promise<boolean> {
  const cutoff = new Date(Date.now() - AUTH_WINDOW_MS);
  const recent = await prisma.authAttempt.count({
    where: { key, createdAt: { gte: cutoff } },
  });
  return recent >= max;
}

export async function recordAttempt(key: string): Promise<void> {
  await prisma.authAttempt.create({ data: { key } });
}

export async function clearAttempts(key: string): Promise<void> {
  await prisma.authAttempt.deleteMany({ where: { key } });
}

/**
 * Sweeps expired rows so the attempts table can't grow without bound. Throttled
 * to run at most once per process per interval.
 */
export async function pruneAttempts(): Promise<void> {
  const now = Date.now();
  if (now - lastPruneAt < AUTH_WINDOW_MS) return;
  lastPruneAt = now;
  await prisma.authAttempt.deleteMany({
    where: { createdAt: { lt: new Date(now - AUTH_WINDOW_MS) } },
  });
}
