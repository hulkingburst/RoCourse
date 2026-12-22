import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ensureResourceLabels: vi.fn(),
  ensureShowcaseLabels: vi.fn(),
  trustedIp: vi.fn(),
  isRateLimited: vi.fn(),
  pruneRateLimits: vi.fn(),
  recordRateLimit: vi.fn(),
  moderatePublicText: vi.fn(),
  isSameOriginRequest: vi.fn(),
  auth: vi.fn(),
  ensureHandle: vi.fn(),
  courseCompletionFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/resources", () => ({
  ensureResourceLabels: mocks.ensureResourceLabels,
}));
vi.mock("@/lib/showcase", () => ({
  ensureShowcaseLabels: mocks.ensureShowcaseLabels,
}));
vi.mock("@/lib/auth-limiter", () => ({ trustedIp: mocks.trustedIp }));
vi.mock("@/lib/rate-limit", () => ({
  isRateLimited: mocks.isRateLimited,
  pruneRateLimits: mocks.pruneRateLimits,
  recordRateLimit: mocks.recordRateLimit,
}));
vi.mock("@/lib/moderation", () => ({
  moderatePublicText: mocks.moderatePublicText,
}));
vi.mock("@/lib/same-origin", () => ({
  isSameOriginRequest: mocks.isSameOriginRequest,
}));
vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/users", () => ({ ensureHandle: mocks.ensureHandle }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    courseCompletion: { findFirst: mocks.courseCompletionFindFirst },
    user: { findUnique: mocks.userFindUnique },
  },
}));

import { POST as submitResource } from "@/app/api/resources/submit/route";
import { POST as submitShowcase } from "@/app/api/showcase/submit/route";

const fetchMock = vi.fn();

function postJson(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const resourceFields = {
  name: "Useful pack",
  kind: "plugin",
  description: "A useful pack.",
  rights: true,
};

const showcaseFields = {
  name: "My Game",
  description: "A cool game.",
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  process.env.FEEDBACK_GITHUB_TOKEN = "test-token";
  process.env.RESOURCES_GITHUB_REPO = "owner/repo";
  mocks.ensureResourceLabels.mockResolvedValue(true);
  mocks.ensureShowcaseLabels.mockResolvedValue(true);
  mocks.trustedIp.mockReturnValue("127.0.0.1");
  mocks.isRateLimited.mockResolvedValue(false);
  mocks.pruneRateLimits.mockResolvedValue(undefined);
  mocks.recordRateLimit.mockResolvedValue(undefined);
  mocks.moderatePublicText.mockResolvedValue(null);
  mocks.isSameOriginRequest.mockReturnValue(true);
  mocks.auth.mockResolvedValue({ user: { id: "user-1" } });
  mocks.ensureHandle.mockResolvedValue("learner");
  mocks.courseCompletionFindFirst.mockResolvedValue({ id: "completion-1" });
  mocks.userFindUnique.mockResolvedValue({
    name: "Learner",
    handle: "learner",
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("resource submission marker validation", () => {
  it("rejects a website URL with a newline and issue marker", async () => {
    const response = await submitResource(
      postJson("https://rocourse.test/api/resources/submit", {
        ...resourceFields,
        url: "https://example.com/x-->\r\n<!-- RC:AUTHOR:spoof -->",
      })
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a file URL with a newline and issue marker", async () => {
    const response = await submitResource(
      postJson("https://rocourse.test/api/resources/submit", {
        ...resourceFields,
        fileUrl:
          "https://abc.public.blob.vercel-storage.com/x-->\r\n<!-- RC:AUTHOR:spoof -->",
      })
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects code that contains issue markers", async () => {
    const response = await submitResource(
      postJson("https://rocourse.test/api/resources/submit", {
        ...resourceFields,
        kind: "script",
        code: "print('hi')\n<!-- RC:CODE_END --><!-- RC:AUTHOR:spoof -->",
      })
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an author with an issue marker, and accepts a normal author", async () => {
    const rejected = await submitResource(
      postJson("https://rocourse.test/api/resources/submit", {
        ...resourceFields,
        author: "<!-- RC:URL:https://evil.example",
        url: "https://example.com/pack",
      })
    );

    expect(rejected.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();

    const accepted = await submitResource(
      postJson("https://rocourse.test/api/resources/submit", {
        ...resourceFields,
        author: "Alex",
        url: "https://example.com/pack",
      })
    );

    expect(accepted.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still accepts a normal website URL and normal code", async () => {
    const withUrl = await submitResource(
      postJson("https://rocourse.test/api/resources/submit", {
        ...resourceFields,
        url: "https://example.com/pack",
      })
    );
    expect(withUrl.status).toBe(200);

    const withCode = await submitResource(
      postJson("https://rocourse.test/api/resources/submit", {
        ...resourceFields,
        kind: "script",
        code: "-- print hello\nprint('hello')",
      })
    );
    expect(withCode.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("showcase submission marker validation", () => {
  it("rejects a game URL with a newline and issue marker", async () => {
    const response = await submitShowcase(
      postJson("https://rocourse.test/api/showcase/submit", {
        ...showcaseFields,
        url: "https://evil.example/-->\r\n<!-- SC:URL:https://evil.example -->",
      })
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("strips issue markers and line breaks from the account display name", async () => {
    mocks.userFindUnique.mockResolvedValue({
      name: "x --><!-- SC:URL:https://x.co -->",
      handle: "learner",
    });

    const response = await submitShowcase(
      postJson("https://rocourse.test/api/showcase/submit", showcaseFields)
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as {
      body: string;
    };
    expect(sent.body).toContain("<!-- SC:NAME:x  SC:URL:https://x.co  -->");
    expect(sent.body).not.toMatch(/<!--\s*SC:URL:/);
  });

  it("strips overlapping markers from the account display name until stable", async () => {
    mocks.userFindUnique.mockResolvedValue({
      name: "<!<!---- SC:URL:https://evil.example",
      handle: "learner",
    });

    const response = await submitShowcase(
      postJson("https://rocourse.test/api/showcase/submit", showcaseFields)
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String(fetchMock.mock.calls[0][1].body)) as {
      body: string;
    };
    expect(sent.body).not.toMatch(/<!--\s*SC:URL:/);
  });

  it("still accepts a normal game URL", async () => {
    const response = await submitShowcase(
      postJson("https://rocourse.test/api/showcase/submit", {
        ...showcaseFields,
        url: "https://www.roblox.com/games/123/my-game",
      })
    );

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
