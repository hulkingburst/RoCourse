import { NextResponse } from "next/server";
import { trustedIp } from "@/lib/auth-limiter";
import {
  HANDOFF_TOKEN_RE,
  parseStoredHandoffPayload,
} from "@/lib/handoff";
import {
  createSessionCookie,
  type SessionUserRecord,
} from "@/lib/handoff-session";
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

// Claims are same-origin only and token-guarded; this is just an abuse cap.
const LIMIT_PER_IP = 60;
const LIMIT_WINDOW_MS = 60 * 60 * 1000;
const limitKey = (ip: string) => `handoff-claim:${ip}`;

/**
 * Claims a handoff token exactly once. The row is deleted with a guarded
 * `deleteMany` and only the request whose delete affected one row receives the
 * payload, so two concurrent claims of the same token can never both succeed.
 * Expired rows are rejected and removed; a missing row (already used) is 404.
 *
 * If the row is bound to a user id (set server-side from the old host's
 * session), the response also sets a fresh NextAuth session cookie on this
 * origin for that same account. The user id is never returned in the body.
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
    await prisma.progressHandoff.deleteMany({ where: { id: token } });
    return NextResponse.json(
      { error: "Expired token" },
      { status: 410, headers: PRIVATE_JSON_HEADERS }
    );
  }

  const checked = parseStoredHandoffPayload(row.data);
  if (!checked.ok) {
    await prisma.progressHandoff.deleteMany({ where: { id: token } });
    return NextResponse.json(
      { error: "Invalid handoff" },
      { status: 500, headers: PRIVATE_JSON_HEADERS }
    );
  }

  const deleted = await prisma.progressHandoff.deleteMany({
    where: { id: token },
  });
  if (deleted.count !== 1) {
    return NextResponse.json(
      { error: "Invalid or already used token" },
      { status: 404, headers: PRIVATE_JSON_HEADERS }
    );
  }

  // Move the old origin's signed-in session to this origin, if the handoff was
  // bound to an account. Re-check the account exists before minting a cookie.
  let setCookie: string | null = null;
  let signedIn = false;
  const userId = (row as { userId?: string | null }).userId ?? null;
  if (userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        name: true,
        handle: true,
        avatar: true,
        title: true,
        status: true,
      },
    });
    if (user) {
      try {
        setCookie = await createSessionCookie(
          request,
          user as unknown as SessionUserRecord
        );
        signedIn = true;
      } catch {
        // Session transfer is optional; the progress payload still lands.
        setCookie = null;
        signedIn = false;
      }
    }
  }

  await recordRateLimit(limitKey(ip));
  await pruneRateLimits();

  const response = NextResponse.json(
    { ok: true, payload: checked.payload, signedIn },
    { headers: PRIVATE_JSON_HEADERS }
  );
  if (setCookie) response.headers.append("Set-Cookie", setCookie);
  return response;
}
