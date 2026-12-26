import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import sitemapLastmod from "@/generated/sitemap-lastmod.json";
import { routing } from "@/i18n/routing";
import { getCourseStructure } from "@/lib/lessons";
import { languageAlternates, localizedUrl } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";

const lastmod = sitemapLastmod as Record<string, string>;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const entries = sitemap();
const byUrl = new Map(entries.map((entry) => [entry.url, entry]));
const routePaths = new Set(entries.map((entry) => routePathOf(entry.url)));

const STATIC_PATHS = [
  "/",
  "/lessons",
  "/playground",
  "/reference",
  "/resources",
  "/guides",
  "/guides/how-to-make-a-game-in-roblox",
  "/guides/roblox-scripting-for-beginners",
  "/guides/what-is-luau",
  "/guides/fix-common-luau-errors",
  "/guides/learn-roblox-scripting-in-a-week",
  "/faq",
  "/quiz",
  "/quiz/daily",
  "/quiz/drills",
  "/showcase",
  "/privacy",
  "/terms",
  "/contact",
];

const NOINDEX_PATHS = [
  "/questions",
  "/leaderboard",
  "/settings",
  "/profile",
  "/certificate",
  "/submit",
  "/search",
  "/handoff",
];

function fullPath(url: string): string {
  return url.startsWith(SITE_URL) ? url.slice(SITE_URL.length) || "/" : url;
}

function routePathOf(url: string): string {
  const path = fullPath(url);
  if (path === "/es") return "/";
  if (path.startsWith("/es/")) return path.slice(3);
  return path;
}

function localeOf(url: string): string {
  const path = fullPath(url);
  return path === "/es" || path.startsWith("/es/") ? "es" : "en";
}

function disallowedRules(): string[] {
  const rules = robots().rules;
  const list = Array.isArray(rules) ? rules : [rules];
  return list.flatMap((rule) => {
    const disallow = rule.disallow;
    if (!disallow) return [];
    return Array.isArray(disallow) ? disallow : [disallow];
  });
}

function isDisallowed(path: string, rule: string): boolean {
  return rule.endsWith("/")
    ? path.startsWith(rule)
    : path === rule || path.startsWith(`${rule}/`);
}

describe("sitemap coverage", () => {
  it("lists every indexable route in both locales and leaves /questions out", () => {
    for (const path of STATIC_PATHS) {
      expect(routePaths.has(path), path).toBe(true);
    }
    for (const section of getCourseStructure()) {
      for (const lesson of section.lessons) {
        expect(routePaths.has(`/lessons/${lesson.slug}`), lesson.slug).toBe(true);
      }
    }
    expect(routePaths.has("/questions")).toBe(false);
    expect(entries).toHaveLength(routePaths.size * routing.locales.length);
    for (const path of routePaths) {
      for (const locale of routing.locales) {
        const url = localizedUrl(path, locale);
        expect(byUrl.has(url), `${locale} ${path}`).toBe(true);
        expect(localeOf(url)).toBe(locale);
      }
    }
  });

  it("gives every entry self-canonical alternates for en, es and x-default", () => {
    expect(entries[0].url).toBe(SITE_URL);
    for (const entry of entries) {
      const path = routePathOf(entry.url);
      const locale = localeOf(entry.url);
      const languages = entry.alternates?.languages as Record<string, string>;
      expect(entry.url.startsWith(SITE_URL)).toBe(true);
      expect(entry.url).not.toContain("ro-course.vercel.app");
      expect(languages).toEqual(languageAlternates(path));
      expect(languages[locale]).toBe(entry.url);
      expect(languages["x-default"]).toBe(localizedUrl(path, "en"));
    }
  });

  it("never lists a URL that robots.txt disallows or that is noindex", () => {
    const disallow = disallowedRules();
    for (const entry of entries) {
      const path = fullPath(entry.url);
      for (const rule of disallow) {
        expect(isDisallowed(path, rule), `${path} vs ${rule}`).toBe(false);
      }
      const route = routePathOf(entry.url);
      for (const prefix of NOINDEX_PATHS) {
        expect(
          route === prefix || route.startsWith(`${prefix}/`),
          `${entry.url} is noindex`
        ).toBe(false);
      }
    }
  });
});

describe("sitemap lastmod", () => {
  it("takes every date from the committed git history map", () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const entry of entries) {
      const path = routePathOf(entry.url);
      expect(entry.lastModified, entry.url).toMatch(DATE_RE);
      expect(entry.lastModified, entry.url).toBe(lastmod[path]);
      expect(String(entry.lastModified) <= today, entry.url).toBe(true);
    }
    const distinct = new Set(entries.map((entry) => entry.lastModified));
    expect(distinct.size).toBeGreaterThan(20);
    expect(lastmod["/lessons/welcome"]).not.toBe(lastmod["/lessons/final-project"]);
    expect(Object.keys(lastmod).sort()).toEqual([...routePaths].sort());
  });
});

describe("robots.txt", () => {
  it("keeps the sitemap and blocks private paths in both locales", () => {
    expect(robots().sitemap).toBe("https://rocourse.dev/sitemap.xml");
    const disallow = disallowedRules();
    for (const rule of [
      "/api/",
      "/u/",
      "/es/u/",
      "/settings",
      "/es/settings",
      "/certificate",
      "/es/certificate",
      "/certificate/",
      "/es/certificate/",
      "/leaderboard",
      "/es/leaderboard",
    ]) {
      expect(disallow).toContain(rule);
    }
    expect(disallow).not.toContain("/");
    expect(disallow).not.toContain("/questions");
    expect(disallow).not.toContain("/es/questions");
  });
});
