import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { trustedIp } from "@/lib/auth-limiter";
import {
  HANDOFF_TOKEN_RE,
  parseStoredHandoffPayload,
} from "@/lib/handoff";
import { maskEmail } from "@/lib/privacy";
import { PRIVATE_JSON_HEADERS } from "@/lib/private-json";
import { prisma } from "@/lib/prisma";
import {
  isRateLimited,
  pruneRateLimits,
  recordRateLimit,
} from "@/lib/rate-limit";
import { isSameOriginRequest } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A single /handoff page view calls preview once; this is just an abuse cap.
const LIMIT_PER_IP = 120;
const LIMIT_WINDOW_MS = 60 * 60 * 1000;
const limitKey = (ip: string) => `handoff-preview:${ip}`;

/**
 * Tells the /handoff confirmation screen what a token is for, without
 * claiming or modifying it. For a token bound to an account it returns a
 * masked email and whether the current session belongs to a different
 * account, so the page can ask before any sign-in or progress merge happens.
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  }

  const ip = trustedIp(request.headers);
  if (await isRateLimited(limitKey(ip), LIMIT_PER_IP, LIMIT_WINDOW_MS)) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: PRIVATE_JSON_HEADERS }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid payload" },
      { status: 400, headers: PRIVATE_JSON_HEADERS }
    );
  }
  const token = (body as { token?: unknown })?.token;
  if (typeof token !== "string" || !HANDOFF_TOKEN_RE.test(token)) {
    return NextResponse.json(
      { error: "Invalid token" },
      { status: 400, headers: PRIVATE_JSON_HEADERS }
    );
  }

  const row = await prisma.progressHandoff.findUnique({ where: { id: token } });
  if (!row) {
    return NextResponse.json(
      { error: "Invalid or already used token" },
      { status: 404, headers: PRIVATE_JSON_HEADERS }
    );
  }

  const expiresAt =
    row.expiresAt instanceof Date
      ? row.expiresAt.getTime()
      : Date.parse(String(row.expiresAt));
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return NextResponse.json(
      { error: "Expired token" },
      { status: 410, headers: PRIVATE_JSON_HEADERS }
    );
  }

  const checked = parseStoredHandoffPayload(row.data);
  if (!checked.ok) {
    return NextResponse.json(
      { error: "Invalid handoff" },
      { status: 500, headers: PRIVATE_JSON_HEADERS }
    );
  }

  const boundUserId = (row as { userId?: string | null }).userId ?? null;
  let signedIn = false;
  let maskedEmail: string | null = null;
  let conflict = false;
  if (boundUserId) {
    // Check the current session against the bound user id even when that
    // account row no longer exists, so preview and claim always agree.
    let currentUserId: string | null = null;
    try {
      const session = await auth();
      if (
        typeof session?.user?.id === "string" &&
        session.user.id.length > 0
      ) {
        currentUserId = session.user.id;
      }
    } catch {
      return NextResponse.json(
        { error: "Session check failed" },
        { status: 503, headers: PRIVATE_JSON_HEADERS }
      );
    }
    conflict = currentUserId !== null && currentUserId !== boundUserId;

    const user = await prisma.user.findUnique({
      where: { id: boundUserId },
      select: { id: true, email: true },
    });
    if (user) {
      signedIn = true;
      maskedEmail = maskEmail(user.email);
    }
  }

  await recordRateLimit(limitKey(ip));
  await pruneRateLimits();

  return NextResponse.json(
    { ok: true, signedIn, maskedEmail, conflict },
    { headers: PRIVATE_JSON_HEADERS }
  );
}
