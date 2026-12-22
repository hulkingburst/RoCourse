import { beforeEach, describe, expect, it, vi } from "vitest";
import { HANDOFF_TTL_MS, MAX_HANDOFF_BYTES } from "@/lib/handoff";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import type { ProgressSnapshot } from "@/lib/sync-types";

interface HandoffRow {
  id: string;
  data: unknown;
  createdAt: Date;
  expiresAt: Date;
}

const mocks = vi.hoisted(() => {
  const rows = new Map<string, HandoffRow>();
  return {
    rows,
    prisma: {
      progressHandoff: {
        create: vi.fn(async ({ data }: { data: HandoffRow }) => {
          const row = { ...data, createdAt: new Date() };
          rows.set(data.id, row);
          return row;
        }),
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
          return rows.get(where.id) ?? null;
        }),
        deleteMany: vi.fn(
          async ({
            where,
          }: {
            where: { id?: string; expiresAt?: { lt: Date } };
          }) => {
            let count = 0;
            for (const [id, row] of rows) {
              const matchesById = where.id !== undefined && where.id === id;
              const matchesExpired =
                where.expiresAt?.lt !== undefined &&
                row.expiresAt.getTime() < where.expiresAt.lt.getTime();
              if (where.id !== undefined ? matchesById : matchesExpired) {
                rows.delete(id);
                count++;
              }
            }
            return { count };
          }
        ),
      },
    },
    rateLimited: vi.fn(async () => false),
    recordRateLimit: vi.fn(async () => {}),
    pruneRateLimits: vi.fn(async () => {}),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/rate-limit", () => ({
  isRateLimited: mocks.rateLimited,
  recordRateLimit: mocks.recordRateLimit,
  pruneRateLimits: mocks.pruneRateLimits,
}));

const createRoute = await import("@/app/api/handoff/route");
const claimRoute = await import("@/app/api/handoff/claim/route");

const validPayload = {
  progress: sanitizeSnapshot({
    lessons: {
      scripts: {
        completedAt: "2026-12-01T12:00:00.000Z",
        lastVisitedAt: "2026-12-01T12:00:00.000Z",
      },
    },
    xp: 30,
    lastUpdated: "2026-12-01T12:00:00.000Z",
  } as unknown as Partial<ProgressSnapshot>),
  guest: { guestId: "guest-12345678", token: "tok", name: "Sam" },
};

function createRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://rocourse.dev/api/handoff", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function claimRequest(token: unknown, headers: Record<string, string> = {}) {
  return new Request("https://rocourse.dev/api/handoff/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ token }),
  });
}

async function createToken(): Promise<string> {
  const response = await createRoute.POST(
    createRequest(validPayload, { Origin: "https://ro-course.vercel.app" })
  );
  const body = (await response.json()) as { token: string };
  return body.token;
}

beforeEach(() => {
  mocks.rows.clear();
  vi.clearAllMocks();
  mocks.rateLimited.mockResolvedValue(false);
});

describe("POST /api/handoff (create)", () => {
  it("stores a valid payload under a random token with a short expiry and CORS header", async () => {
    const before = Date.now();
    const response = await createRoute.POST(
      createRequest(validPayload, { Origin: "https://ro-course.vercel.app" })
    );
    expect(response.status).toBe(201);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://ro-course.vercel.app"
    );
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    const body = (await response.json()) as { token: string; expiresAt: string };
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    const row = mocks.rows.get(body.token);
    expect(row).toBeTruthy();
    expect(row?.data).toEqual(validPayload);
    const ttl = (row as HandoffRow).expiresAt.getTime() - before;
    expect(ttl).toBeGreaterThan(HANDOFF_TTL_MS - 5000);
    expect(ttl).toBeLessThanOrEqual(HANDOFF_TTL_MS + 5000);
    expect(mocks.recordRateLimit).toHaveBeenCalled();
  });

  it("rejects bad payloads strictly", async () => {
    for (const bad of [
      {},
      { progress: { ...validPayload.progress, evil: true } },
      { progress: { ...validPayload.progress, xp: -5 } },
      { progress: validPayload.progress, notifications: [] },
      { guest: { guestId: "short", token: null, name: "A" } },
    ]) {
      const response = await createRoute.POST(createRequest(bad));
      expect(response.status).toBe(400);
    }
    expect(mocks.rows.size).toBe(0);
  });

  it("rejects malformed JSON and oversized bodies", async () => {
    expect((await createRoute.POST(createRequest("not json"))).status).toBe(400);
    const huge = JSON.stringify({
      progress: validPayload.progress,
      pad: "x".repeat(MAX_HANDOFF_BYTES),
    });
    expect((await createRoute.POST(createRequest(huge))).status).toBe(413);
  });

  it("rejects an unrelated Origin and answers allowed CORS preflights", async () => {
    const evil = await createRoute.POST(
      createRequest(validPayload, { Origin: "https://evil.example" })
    );
    expect(evil.status).toBe(403);

    const preflight = await createRoute.OPTIONS(
      new Request("https://rocourse.dev/api/handoff", {
        method: "OPTIONS",
        headers: { Origin: "https://ro-course.vercel.app" },
      })
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://ro-course.vercel.app"
    );
    expect(preflight.headers.get("Access-Control-Allow-Headers")).toContain(
      "Content-Type"
    );
  });

  it("rate-limits handoff creation", async () => {
    mocks.rateLimited.mockResolvedValue(true);
    const response = await createRoute.POST(createRequest(validPayload));
    expect(response.status).toBe(429);
    expect(mocks.rows.size).toBe(0);
  });

  it("sweeps expired tokens before storing a new one", async () => {
    const realNow = Date.now();
    vi.useFakeTimers();
    try {
      // Move past the cleanup throttle so the sweep runs.
      vi.setSystemTime(realNow + 11 * 60 * 1000);
      mocks.rows.set("expired", {
        id: "expired",
        data: validPayload,
        createdAt: new Date(realNow - 20 * 60 * 1000),
        expiresAt: new Date(realNow - 10 * 60 * 1000),
      });
      const response = await createRoute.POST(createRequest(validPayload));
      expect(response.status).toBe(201);
      expect(mocks.rows.has("expired")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("POST /api/handoff/claim (single use)", () => {
  it("returns the payload once and deletes the token", async () => {
    const token = await createToken();
    const response = await claimRoute.POST(claimRequest(token));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    const body = (await response.json()) as { ok: boolean; payload: unknown };
    expect(body.ok).toBe(true);
    expect(body.payload).toEqual(validPayload);
    expect(mocks.rows.has(token)).toBe(false);
  });

  it("rejects a duplicate claim of the same token", async () => {
    const token = await createToken();
    expect((await claimRoute.POST(claimRequest(token))).status).toBe(200);
    const second = await claimRoute.POST(claimRequest(token));
    expect(second.status).toBe(404);
  });

  it("rejects and removes an expired token", async () => {
    const token = await createToken();
    const row = mocks.rows.get(token) as HandoffRow;
    row.expiresAt = new Date(Date.now() - 1000);
    const response = await claimRoute.POST(claimRequest(token));
    expect(response.status).toBe(410);
    expect(mocks.rows.has(token)).toBe(false);
  });

  it("rejects malformed, unknown and cross-origin claims", async () => {
    expect((await claimRoute.POST(claimRequest("not-a-token"))).status).toBe(400);
    expect(
      (await claimRoute.POST(claimRequest("a".repeat(64)))).status
    ).toBe(404);
    const token = await createToken();
    const crossSite = await claimRoute.POST(
      claimRequest(token, {
        Origin: "https://evil.example",
        "Sec-Fetch-Site": "cross-site",
      })
    );
    expect(crossSite.status).toBe(403);
    expect(mocks.rows.has(token)).toBe(true);
  });

  it("accepts stored data returned as a JSON string by the database driver", async () => {
    const token = await createToken();
    const row = mocks.rows.get(token) as HandoffRow;
    row.data = JSON.stringify(validPayload);
    const response = await claimRoute.POST(claimRequest(token));
    expect(response.status).toBe(200);
    expect(((await response.json()) as { payload: unknown }).payload).toEqual(
      validPayload
    );
  });

  it("rate-limits claims", async () => {
    mocks.rateLimited.mockResolvedValue(true);
    const response = await claimRoute.POST(claimRequest("a".repeat(64)));
    expect(response.status).toBe(429);
  });
});
