import type { MetadataRoute } from "next";
import sitemapLastmod from "@/generated/sitemap-lastmod.json";
import { routing } from "@/i18n/routing";
import { getCourseStructure } from "@/lib/lessons";
import { languageAlternates, localizedUrl } from "@/lib/seo";

/**
 * Real modification dates, keyed by locale-independent path. They come from
 * the git history of each route's own source and lesson files (see
 * scripts/generate-sitemap-dates.mjs) and are committed in
 * src/generated/sitemap-lastmod.json, so a rebuild never stamps every entry
 * with the build day.
 */
const lastModByPath = sitemapLastmod as Record<string, string>;

type ChangeFrequency = NonNullable<
  MetadataRoute.Sitemap[number]["changeFrequency"]
>;

interface SitemapRoute {
  path: string;
  changeFrequency?: ChangeFrequency;
  priority: number;
}

/**
 * Every indexable static route, each published for English and Spanish with
 * hreflang alternates. `/questions` is deliberately left out: the list is
 * user-generated, reads the database on every request, and shows only a
 * "temporarily disabled" notice during a database outage. The Spanish pages
 * are indexable too, so every route gets its `/es` entry on the same dates.
 */
const STATIC_ROUTES: SitemapRoute[] = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/lessons", changeFrequency: "weekly", priority: 0.9 },
  { path: "/playground", changeFrequency: "monthly", priority: 0.8 },
  { path: "/reference", changeFrequency: "weekly", priority: 0.8 },
  { path: "/resources", changeFrequency: "weekly", priority: 0.6 },
  { path: "/guides", changeFrequency: "monthly", priority: 0.7 },
  { path: "/guides/how-to-make-a-game-in-roblox", changeFrequency: "monthly", priority: 0.7 },
  { path: "/guides/roblox-scripting-for-beginners", changeFrequency: "monthly", priority: 0.7 },
  { path: "/guides/what-is-luau", changeFrequency: "monthly", priority: 0.7 },
  { path: "/guides/fix-common-luau-errors", changeFrequency: "monthly", priority: 0.7 },
  { path: "/guides/learn-roblox-scripting-in-a-week", changeFrequency: "monthly", priority: 0.7 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.4 },
  { path: "/quiz", changeFrequency: "monthly", priority: 0.6 },
  { path: "/quiz/daily", changeFrequency: "monthly", priority: 0.5 },
  { path: "/quiz/drills", changeFrequency: "monthly", priority: 0.5 },
  { path: "/showcase", changeFrequency: "monthly", priority: 0.6 },
  { path: "/privacy", priority: 0.2 },
  { path: "/terms", priority: 0.2 },
  { path: "/contact", priority: 0.2 },
];

function entriesFor(route: SitemapRoute): MetadataRoute.Sitemap {
  const lastModified = lastModByPath[route.path];
  const languages = languageAlternates(route.path);
  return routing.locales.map((locale) => ({
    url: localizedUrl(route.path, locale),
    ...(lastModified ? { lastModified } : {}),
    ...(route.changeFrequency ? { changeFrequency: route.changeFrequency } : {}),
    priority: route.priority,
    alternates: { languages },
  }));
}

export default function sitemap(): MetadataRoute.Sitemap {
  const lessonRoutes: SitemapRoute[] = getCourseStructure()
    .flatMap((section) => section.lessons)
    .map((lesson) => ({
      path: `/lessons/${lesson.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }));

  return [...STATIC_ROUTES, ...lessonRoutes].flatMap(entriesFor);
}
