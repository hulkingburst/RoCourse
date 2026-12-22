import { NextResponse } from "next/server";
import { trustedIp } from "@/lib/auth-limiter";
import {
  HANDOFF_TOKEN_RE,
  parseStoredHandoffPayload,
} from "@/lib/handoff";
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

  await recordRateLimit(limitKey(ip));
  await pruneRateLimits();

  return NextResponse.json(
    { ok: true, payload: checked.payload },
    { headers: PRIVATE_JSON_HEADERS }
  );
}
