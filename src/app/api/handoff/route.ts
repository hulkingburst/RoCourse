import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { trustedIp } from "@/lib/auth-limiter";
import {
  HANDOFF_TTL_MS,
  MAX_HANDOFF_BYTES,
  createHandoffToken,
  isAllowedHandoffOrigin,
  validateHandoffPayload,
} from "@/lib/handoff";
import { PRIVATE_JSON_HEADERS } from "@/lib/private-json";
import { prisma } from "@/lib/prisma";
import {
  isRateLimited,
  pruneRateLimits,
  recordRateLimit,
} from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A learner's browser creates at most one handoff. The limit is generous for a
// shared address (a school or household) while stopping token-table flooding.
const LIMIT_PER_IP = 20;
const LIMIT_WINDOW_MS = 60 * 60 * 1000;
const limitKey = (ip: string) => `handoff:${ip}`;

const SWEEP_INTERVAL_MS = 10 * 60 * 1000;
let lastSweepAt = 0;

function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** CORS preflight from the retired Vercel origin (or a local test origin). */
export async function OPTIONS(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !isAllowedHandoffOrigin(origin, request.url)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  return new NextResponse(null, { status: 204, headers: corsHeaders(origin) });
}

/**
 * Stores a validated progress handoff under a fresh random single-use token.
 * Only the retired origin (or this site / same host) may post one; the payload
 * is strictly checked against the ProgressSnapshot schema and capped in size.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!isAllowedHandoffOrigin(origin, request.url)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }
  const headers = { ...PRIVATE_JSON_HEADERS, ...corsHeaders(origin) };

  const ip = trustedIp(request.headers);
  if (await isRateLimited(limitKey(ip), LIMIT_PER_IP, LIMIT_WINDOW_MS)) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers }
    );
  }

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400, headers });
  }
  if (raw.length > MAX_HANDOFF_BYTES) {
    return NextResponse.json(
      { error: "Payload too large" },
      { status: 413, headers }
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400, headers });
  }

  const checked = validateHandoffPayload(body);
  if (!checked.ok) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400, headers });
  }

  // Best-effort cleanup of expired tokens, at most once per interval so a
  // burst of handoffs does not pay a delete on every request.
  if (Date.now() - lastSweepAt > SWEEP_INTERVAL_MS) {
    lastSweepAt = Date.now();
    try {
      await prisma.progressHandoff.deleteMany({
        where: { expiresAt: { lt: new Date() } },
      });
    } catch {
      // Cleanup is optional; the claim path still rejects expired rows.
    }
  }

  const token = createHandoffToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + HANDOFF_TTL_MS);
  await prisma.progressHandoff.create({
    data: {
      id: token,
      data: checked.payload as unknown as Prisma.InputJsonValue,
      expiresAt,
    },
  });

  await recordRateLimit(limitKey(ip));
  await pruneRateLimits();

  return NextResponse.json(
    { token, expiresAt: expiresAt.toISOString() },
    { status: 201, headers }
  );
}
