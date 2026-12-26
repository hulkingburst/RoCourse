import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOMAIN_CONFIG,
  domainAction,
  legacyRedirectMap,
  type DomainConfig,
} from "@/lib/domain-redirect";

const config: DomainConfig = {
  siteUrl: "https://rocourse.dev",
  legacyHost: "ro-course.vercel.app",
  handoffPath: "/handoff",
};

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const GOOGLEBOT_UA =
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

function request(overrides: Partial<Parameters<typeof domainAction>[0]> = {}) {
  return {
    host: "rocourse.dev",
    pathname: "/",
    search: "",
    protocol: "https:",
    method: "GET",
    accept: "text/html",
    userAgent: BROWSER_UA,
    ...overrides,
  };
}

describe("legacy Vercel host redirect map", () => {
  it("301s every path to the same path and query on rocourse.dev", () => {
    for (const [pathname, search] of [
      ["/", ""],
      ["/lessons/loops", ""],
      ["/es/lessons/loops", "?step=2"],
      ["/playground", "?x=1&y=2"],
      ["/api/sync", ""],
      ["/sitemap.xml", ""],
    ] as const) {
      expect(legacyRedirectMap(pathname, search, config)).toBe(
        `https://rocourse.dev${pathname}${search}`
      );
    }
  });

  it("does not redirect the handoff page or the handoff create endpoint", () => {
    expect(legacyRedirectMap("/handoff", "", config)).toBeNull();
    expect(legacyRedirectMap("/handoff/", "?to=%2Flessons", config)).toBeNull();
    expect(legacyRedirectMap("/api/handoff", "", config)).toBeNull();
  });

  it("serves POST /api/handoff on the legacy origin same-origin but 301s claim", () => {
    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/api/handoff",
          method: "POST",
          accept: "*/*",
        }),
        config
      )
    ).toEqual({ type: "pass" });
    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/api/handoff/claim",
          method: "POST",
          accept: "*/*",
        }),
        config
      )
    ).toEqual({
      type: "redirect",
      status: 301,
      location: "https://rocourse.dev/api/handoff/claim",
    });
  });

  it("uses the configured site origin", () => {
    const other: DomainConfig = {
      ...config,
      siteUrl: "https://new.example",
    };
    expect(legacyRedirectMap("/lessons", "?a=1", other)).toBe(
      "https://new.example/lessons?a=1"
    );
  });

  it("301s non-document requests (API, assets, crawlers) with the same path and query", () => {
    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/lessons/loops",
          search: "?a=1",
          accept: "*/*",
        }),
        config
      )
    ).toEqual({
      type: "redirect",
      status: 301,
      location: "https://rocourse.dev/lessons/loops?a=1",
    });

    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/api/sync",
          method: "POST",
          accept: "application/json",
        }),
        config
      )
    ).toEqual({
      type: "redirect",
      status: 301,
      location: "https://rocourse.dev/api/sync",
    });
  });

  it("serves the handoff page on the legacy origin for page navigations, keeping the destination", () => {
    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/lessons/loops",
          search: "?step=3",
          accept: "text/html,application/xhtml+xml",
        }),
        config
      )
    ).toEqual({ type: "handoff", destination: "/lessons/loops?step=3" });
  });

  it("301s search crawlers and other non-browser clients even when they accept HTML", () => {
    for (const userAgent of [
      GOOGLEBOT_UA,
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "Mozilla/5.0 (compatible; Applebot/0.1; +http://www.apple.com/go/applebot)",
      "facebookexternalhit/1.1",
      "Slackbot-LinkExpanding 1.0",
      "curl/8.4.0",
      "python-requests/2.31.0",
      "",
      undefined,
    ]) {
      expect(
        domainAction(
          request({
            host: "ro-course.vercel.app",
            pathname: "/es/lessons/loops",
            search: "?step=2",
            accept: "text/html,application/xhtml+xml",
            userAgent,
          }),
          config
        ),
        String(userAgent)
      ).toEqual({
        type: "redirect",
        status: 301,
        location: "https://rocourse.dev/es/lessons/loops?step=2",
      });
    }
  });

  it("keeps serving /handoff to everyone, crawlers included", () => {
    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/handoff",
          accept: "text/html",
          userAgent: GOOGLEBOT_UA,
        }),
        config
      )
    ).toEqual({ type: "handoff", destination: "/lessons" });
  });

  it("still serves the real handoff page to a browser navigation", () => {
    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/lessons/loops",
          accept: "text/html,application/xhtml+xml",
        }),
        config
      )
    ).toEqual({ type: "handoff", destination: "/lessons/loops" });
  });

  it("always serves /handoff itself instead of redirecting it", () => {
    expect(
      domainAction(
        request({ host: "ro-course.vercel.app", pathname: "/handoff" }),
        config
      )
    ).toEqual({ type: "handoff", destination: "/lessons" });
    expect(
      domainAction(
        request({
          host: "ro-course.vercel.app",
          pathname: "/handoff",
          accept: "*/*",
        }),
        config
      )
    ).toEqual({ type: "handoff", destination: "/lessons" });
  });

  it("handles the host with a port or uppercase letters", () => {
    expect(
      domainAction(
        request({
          host: "RO-COURSE.VERCEL.APP:443",
          pathname: "/lessons",
          accept: "*/*",
        }),
        config
      )
    ).toEqual({
      type: "redirect",
      status: 301,
      location: "https://rocourse.dev/lessons",
    });
  });
});

describe("canonical host HTTPS and www rules", () => {
  it("301s http://rocourse.dev to https with the same path and query", () => {
    expect(
      domainAction(
        request({
          host: "rocourse.dev",
          pathname: "/lessons/loops",
          search: "?a=1",
          protocol: "http:",
        }),
        config
      )
    ).toEqual({
      type: "redirect",
      status: 301,
      location: "https://rocourse.dev/lessons/loops?a=1",
    });
  });

  it("301s www.rocourse.dev (http or https) to the apex with the same path and query", () => {
    expect(
      domainAction(
        request({
          host: "www.rocourse.dev",
          pathname: "/playground",
          search: "?x=2",
          protocol: "https:",
        }),
        config
      )
    ).toEqual({
      type: "redirect",
      status: 301,
      location: "https://rocourse.dev/playground?x=2",
    });
    expect(
      domainAction(
        request({
          host: "www.rocourse.dev",
          pathname: "/",
          protocol: "http",
        }),
        config
      )
    ).toEqual({
      type: "redirect",
      status: 301,
      location: "https://rocourse.dev/",
    });
  });

  it("passes https://rocourse.dev through and leaves unrelated hosts alone", () => {
    expect(domainAction(request(), config)).toEqual({ type: "pass" });
    for (const host of [
      "rocourse.rocourse.workers.dev",
      "localhost:3111",
      "127.0.0.1:3111",
      "preview-123.vercel.app",
    ]) {
      expect(domainAction(request({ host }), config)).toEqual({ type: "pass" });
    }
  });

  it("does not force HTTPS when the configured site itself is http (local preview)", () => {
    const local: DomainConfig = {
      ...config,
      siteUrl: "http://localhost:3111",
    };
    expect(
      domainAction(
        request({ host: "localhost:3111", protocol: "http:" }),
        local
      )
    ).toEqual({ type: "pass" });
  });

  it("exports the default config matching the canonical constants", () => {
    expect(DEFAULT_DOMAIN_CONFIG.siteUrl).toBe("https://rocourse.dev");
    expect(DEFAULT_DOMAIN_CONFIG.legacyHost).toBe("ro-course.vercel.app");
    expect(DEFAULT_DOMAIN_CONFIG.handoffPath).toBe("/handoff");
  });
});
