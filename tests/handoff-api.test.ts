import { decode } from "next-auth/jwt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HANDOFF_TTL_MS, MAX_HANDOFF_BYTES } from "@/lib/handoff";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";
import type { ProgressSnapshot } from "@/lib/sync-types";

interface HandoffRow {
  id: string;
  data: unknown;
  userId: string | null;
  createdAt: Date;
  expiresAt: Date;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  handle: string | null;
  avatar: string | null;
  title: string | null;
  status: string | null;
}

const TEST_SECRET = "handoff-test-secret-0123456789abcdef";

const mocks = vi.hoisted(() => {
  const rows = new Map<string, HandoffRow>();
  const users = new Map<string, UserRow>();
  return {
    rows,
    users,
    auth: vi.fn(async (): Promise<{ user: { id: string } } | null> => null),
    prisma: {
      progressHandoff: {
        create: vi.fn(
          async ({
            data,
          }: {
            data: Omit<HandoffRow, "createdAt" | "userId"> & {
              userId?: string | null;
            };
          }) => {
            const row: HandoffRow = {
              ...data,
              userId: data.userId ?? null,
              createdAt: new Date(),
            };
            rows.set(data.id, row);
            return row;
          }
        ),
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
      user: {
        findUnique: vi.fn(
          async ({ where }: { where: { id: string } }) =>
            users.get(where.id) ?? null
        ),
      },
    },
    rateLimited: vi.fn(async () => false),
    recordRateLimit: vi.fn(async () => {}),
    pruneRateLimits: vi.fn(async () => {}),
  };
});

vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/rate-limit", () => ({
  isRateLimited: mocks.rateLimited,
  recordRateLimit: mocks.recordRateLimit,
  pruneRateLimits: mocks.pruneRateLimits,
}));

const createRoute = await import("@/app/api/handoff/route");
const claimRoute = await import("@/app/api/handoff/claim/route");
const previewRoute = await import("@/app/api/handoff/preview/route");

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

function claimRequest(
  token: unknown,
  headers: Record<string, string> = {},
  url = "https://rocourse.dev/api/handoff/claim"
) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ token }),
  });
}

function previewRequest(
  token: unknown,
  headers: Record<string, string> = {},
  url = "https://rocourse.dev/api/handoff/preview"
) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ token }),
  });
}

async function createToken(
  payload: unknown = validPayload,
  headers: Record<string, string> = { Origin: "https://ro-course.vercel.app" }
): Promise<string> {
  const response = await createRoute.POST(createRequest(payload, headers));
  const body = (await response.json()) as { token: string };
  return body.token;
}

const testUser: UserRow = {
  id: "user-signed-in-123",
  email: "learner@example.com",
  name: "Learner",
  handle: "learner",
  avatar: null,
  title: null,
  status: null,
};

beforeEach(() => {
  mocks.rows.clear();
  mocks.users.clear();
  vi.clearAllMocks();
  vi.stubEnv("AUTH_SECRET", TEST_SECRET);
  mocks.auth.mockResolvedValue(null);
  mocks.rateLimited.mockResolvedValue(false);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/handoff (create)", () => {
  it("stores a valid payload under a random token with a short expiry and CORS header", async () => {
    // A guest handoff (no server session) is not bound to any account.
    expect(mocks.rows.size).toBe(0);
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
        userId: null,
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

describe("signed-in handoff and one-time session transfer", () => {
  it("binds the server session user id to the token and sets a session cookie on claim", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });

    const createResponse = await createRoute.POST(
      createRequest(validPayload, { Origin: "https://ro-course.vercel.app" })
    );
    expect(createResponse.status).toBe(201);
    const created = (await createResponse.json()) as {
      token: string;
      signedIn: boolean;
    };
    expect(created.signedIn).toBe(true);
    expect(mocks.rows.get(created.token)?.userId).toBe(testUser.id);

    // The visitor on the new origin is signed out before claiming.
    mocks.auth.mockResolvedValue(null);
    const claim = await claimRoute.POST(claimRequest(created.token));
    expect(claim.status).toBe(200);
    const body = (await claim.json()) as {
      ok: boolean;
      payload: unknown;
      signedIn: boolean;
    };
    expect(body.ok).toBe(true);
    expect(body.signedIn).toBe(true);
    expect(body.payload).toEqual(validPayload);
    expect(JSON.stringify(body)).not.toContain(testUser.id);
    expect(mocks.rows.has(created.token)).toBe(false);

    const setCookie = claim.headers.get("set-cookie");
    expect(setCookie).toBeTruthy();
    expect(setCookie).toMatch(/^__Secure-authjs\.session-token=/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`);

    const cookieValue = (setCookie as string).split(";")[0].split("=").slice(1).join("=");
    const decoded = (await decode({
      token: cookieValue,
      secret: TEST_SECRET,
      salt: "__Secure-authjs.session-token",
    })) as Record<string, unknown> | null;
    expect(decoded).toBeTruthy();
    expect(decoded?.id).toBe(testUser.id);
    expect(decoded?.email).toBe(testUser.email);
    expect(decoded?.name).toBe(testUser.name);
    expect(decoded?.handle).toBe(testUser.handle);
    expect(typeof decoded?.exp).toBe("number");
  });

  it("transfers a signed-in learner whose old host localStorage is empty", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });

    const createResponse = await createRoute.POST(
      createRequest(
        { progress: {} },
        { Origin: "https://ro-course.vercel.app" }
      )
    );
    expect(createResponse.status).toBe(201);
    const created = (await createResponse.json()) as {
      token: string;
      signedIn: boolean;
    };
    expect(created.token).toMatch(/^[0-9a-f]{64}$/);
    expect(created.signedIn).toBe(true);
    expect(mocks.rows.get(created.token)?.userId).toBe(testUser.id);

    mocks.auth.mockResolvedValue(null);
    const claim = await claimRoute.POST(claimRequest(created.token));
    expect(claim.status).toBe(200);
    const body = (await claim.json()) as { signedIn: boolean };
    expect(body.signedIn).toBe(true);
    expect(claim.headers.get("set-cookie")).toMatch(
      /^__Secure-authjs\.session-token=/
    );
  });

  it("returns no token for an empty guest handoff, but still includes signedIn:false", async () => {
    const response = await createRoute.POST(
      createRequest({ progress: {} }, { Origin: "https://ro-course.vercel.app" })
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      token: null,
      empty: true,
      signedIn: false,
    });
    expect(mocks.rows.size).toBe(0);
  });

  it("never accepts a client-supplied user id", async () => {
    const response = await createRoute.POST(
      createRequest(
        { ...validPayload, userId: "attacker-chosen" },
        { Origin: "https://ro-course.vercel.app" }
      )
    );
    expect(response.status).toBe(400);
    expect(mocks.rows.size).toBe(0);
  });

  it("does not set a cookie when the bound account no longer exists", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "deleted-user" } });
    const token = await createToken();
    mocks.auth.mockResolvedValue(null);
    const claim = await claimRoute.POST(claimRequest(token));
    expect(claim.status).toBe(200);
    const body = (await claim.json()) as { signedIn: boolean; ok: boolean };
    expect(body.ok).toBe(true);
    expect(body.signedIn).toBe(false);
    expect(claim.headers.get("set-cookie")).toBeNull();
  });

  it("does not set a cookie for an expired or reused signed-in token", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();
    const expiredToken = await createToken();
    (mocks.rows.get(expiredToken) as HandoffRow).expiresAt = new Date(
      Date.now() - 1000
    );

    mocks.auth.mockResolvedValue(null);
    const first = await claimRoute.POST(claimRequest(token));
    expect(first.headers.get("set-cookie")).toBeTruthy();
    const second = await claimRoute.POST(claimRequest(token));
    expect(second.status).toBe(404);
    expect(second.headers.get("set-cookie")).toBeNull();

    const expired = await claimRoute.POST(claimRequest(expiredToken));
    expect(expired.status).toBe(410);
    expect(expired.headers.get("set-cookie")).toBeNull();
  });

  it("keeps an existing session for the same account instead of replacing it", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();

    const claim = await claimRoute.POST(claimRequest(token));
    expect(claim.status).toBe(200);
    const body = (await claim.json()) as { ok: boolean; signedIn: boolean };
    expect(body.ok).toBe(true);
    expect(body.signedIn).toBe(true);
    expect(claim.headers.get("set-cookie")).toBeNull();
    expect(mocks.rows.has(token)).toBe(false);
  });

  it("refuses a token for a different signed-in account and keeps it claimable", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();

    mocks.auth.mockResolvedValue({ user: { id: "other-account" } });
    const refused = await claimRoute.POST(claimRequest(token));
    expect(refused.status).toBe(409);
    expect(refused.headers.get("set-cookie")).toBeNull();
    const refusedBody = (await refused.json()) as Record<string, unknown>;
    expect(refusedBody.payload).toBeUndefined();
    expect(JSON.stringify(refusedBody)).not.toContain(testUser.id);
    expect(mocks.rows.has(token)).toBe(true);

    // The token owner can still claim it later when signed out.
    mocks.auth.mockResolvedValue(null);
    const retry = await claimRoute.POST(claimRequest(token));
    expect(retry.status).toBe(200);
    const retryBody = (await retry.json()) as { signedIn: boolean };
    expect(retryBody.signedIn).toBe(true);
  });

  it("uses the non-secure cookie name on plain HTTP (local preview)", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();
    mocks.auth.mockResolvedValue(null);
    const claim = await claimRoute.POST(
      claimRequest(
        token,
        { Origin: "http://localhost:3111" },
        "http://localhost:3111/api/handoff/claim"
      )
    );
    expect(claim.status).toBe(200);
    const setCookie = claim.headers.get("set-cookie");
    expect(setCookie).toMatch(/^authjs\.session-token=/);
    expect(setCookie).not.toContain("Secure");
  });
});

describe("POST /api/handoff/preview", () => {
  it("returns the masked account email without claiming the token", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();
    mocks.auth.mockResolvedValue(null);

    const response = await previewRoute.POST(previewRequest(token));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    await expect(response.json()).resolves.toEqual({
      ok: true,
      signedIn: true,
      maskedEmail: "l****@example.com",
      conflict: false,
    });
    expect(mocks.rows.has(token)).toBe(true);
  });

  it("describes a guest token and rejects invalid or unknown tokens", async () => {
    const token = await createToken();
    const response = await previewRoute.POST(previewRequest(token));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      signedIn: false,
      maskedEmail: null,
      conflict: false,
    });
    expect(mocks.rows.has(token)).toBe(true);
    expect(
      (await previewRoute.POST(previewRequest("a".repeat(64)))).status
    ).toBe(404);
    expect(
      (await previewRoute.POST(previewRequest("not-a-token"))).status
    ).toBe(400);
  });

  it("flags a conflict when the visitor is signed in to a different account", async () => {
    mocks.users.set(testUser.id, testUser);
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();
    mocks.auth.mockResolvedValue({ user: { id: "other-account" } });

    const response = await previewRoute.POST(previewRequest(token));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      signedIn: true,
      maskedEmail: "l****@example.com",
      conflict: true,
    });
    expect(mocks.rows.has(token)).toBe(true);
  });

  it("flags a conflict for a deleted bound account and agrees with claim", async () => {
    // The token is bound to testUser, and that account row is then deleted.
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();
    expect(mocks.rows.get(token)?.userId).toBe(testUser.id);
    mocks.users.delete(testUser.id);

    // A different account is signed in on this origin.
    mocks.auth.mockResolvedValue({ user: { id: "other-account" } });
    const preview = await previewRoute.POST(previewRequest(token));
    expect(preview.status).toBe(200);
    await expect(preview.json()).resolves.toEqual({
      ok: true,
      signedIn: false,
      maskedEmail: null,
      conflict: true,
    });
    expect(mocks.rows.has(token)).toBe(true);

    // Claim agrees with preview: 409, no cookie, and the token stays.
    const claim = await claimRoute.POST(claimRequest(token));
    expect(claim.status).toBe(409);
    expect(claim.headers.get("set-cookie")).toBeNull();
    expect(mocks.rows.has(token)).toBe(true);
  });

  it("does not flag a conflict for a deleted bound account when signed out", async () => {
    mocks.auth.mockResolvedValue({ user: { id: testUser.id } });
    const token = await createToken();
    mocks.users.delete(testUser.id);
    mocks.auth.mockResolvedValue(null);

    const response = await previewRoute.POST(previewRequest(token));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      signedIn: false,
      maskedEmail: null,
      conflict: false,
    });
    expect(mocks.rows.has(token)).toBe(true);
  });
});
