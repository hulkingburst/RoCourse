import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  DEFAULT_SITE_URL,
  LEGACY_SITE_HOST,
  LEGACY_SITE_ORIGIN,
  SITE_HOST,
  SITE_URL,
  resolveSiteUrl,
} from "@/lib/site";

describe("canonical site URL", () => {
  it("defaults to https://rocourse.dev", () => {
    expect(DEFAULT_SITE_URL).toBe("https://rocourse.dev");
    expect(resolveSiteUrl(undefined)).toBe("https://rocourse.dev");
    expect(resolveSiteUrl("")).toBe("https://rocourse.dev");
    expect(SITE_URL).toBe("https://rocourse.dev");
    expect(SITE_HOST).toBe("rocourse.dev");
  });

  it("reads one env value and normalizes it to an origin", () => {
    expect(resolveSiteUrl("https://rocourse.dev/")).toBe("https://rocourse.dev");
    expect(resolveSiteUrl("rocourse.dev")).toBe("https://rocourse.dev");
    expect(resolveSiteUrl("https://www.rocourse.dev")).toBe("https://www.rocourse.dev");
    expect(resolveSiteUrl("https://example.org/path?x=1")).toBe("https://example.org");
    expect(resolveSiteUrl("http://localhost:3111")).toBe("http://localhost:3111");
  });

  it("ignores a stale env value pointing at the retired Vercel host", () => {
    expect(resolveSiteUrl("https://ro-course.vercel.app")).toBe("https://rocourse.dev");
    expect(resolveSiteUrl("ro-course.vercel.app")).toBe("https://rocourse.dev");
    expect(resolveSiteUrl("ftp://rocourse.dev")).toBe("https://rocourse.dev");
  });

  it("keeps the legacy origin constant for the redirect and handoff code", () => {
    expect(LEGACY_SITE_HOST).toBe("ro-course.vercel.app");
    expect(LEGACY_SITE_ORIGIN).toBe("https://ro-course.vercel.app");
  });
});

describe("crawler files use the canonical URL", () => {
  it("robots.txt points at the sitemap on rocourse.dev", () => {
    expect(robots().sitemap).toBe("https://rocourse.dev/sitemap.xml");
  });

  it("sitemap.xml lists every URL on rocourse.dev and never the old host", () => {
    const entries = sitemap();
    expect(entries.length).toBeGreaterThan(10);
    expect(entries[0].url).toBe("https://rocourse.dev");
    for (const entry of entries) {
      expect(entry.url.startsWith("https://rocourse.dev")).toBe(true);
      expect(entry.url).not.toContain("ro-course.vercel.app");
    }
  });
});
