/**
 * Writes `src/generated/sitemap-lastmod.json`: the route path → date that
 * route's own source (or lesson content) last changed, from `git log`.
 *
 * `src/app/sitemap.ts` uses these dates for `<lastmod>`, so a rebuild never
 * stamps every URL with the build day. The map is committed because the
 * Cloudflare build has no full git history; re-run this script after changing
 * a page, a lesson or a guide, and commit the updated JSON.
 *
 *   npm run sitemap:dates
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT_DIR = path.join(root, "content", "lessons");
const OUT = path.join(root, "src", "generated", "sitemap-lastmod.json");

/**
 * Every static route in the sitemap, mapped to the files that make up its
 * visible content. Directory entries cover the whole folder. A route's date is
 * the latest commit date among its sources.
 */
const STATIC_ROUTES = {
  "/": [
    "src/app/[locale]/(main)/page.tsx",
    "src/components/home/course-overview.tsx",
    "content/lessons",
  ],
  "/lessons": [
    "src/app/[locale]/(main)/lessons/page.tsx",
    "src/components/home/lesson-list.tsx",
    "src/lib/lesson-filters.ts",
    "content/lessons",
  ],
  "/playground": [
    "src/app/[locale]/(main)/playground/page.tsx",
    "src/components/playground",
  ],
  "/reference": [
    "src/app/[locale]/(main)/reference/page.tsx",
    "src/lib/reference.ts",
  ],
  "/resources": [
    "src/app/[locale]/(main)/resources/page.tsx",
    "src/lib/resources.ts",
    "src/lib/resources-shared.ts",
    "src/components/resources",
  ],
  "/guides": ["src/app/[locale]/(main)/guides/page.tsx"],
  "/guides/how-to-make-a-game-in-roblox": [
    "src/app/[locale]/(main)/guides/how-to-make-a-game-in-roblox/page.tsx",
  ],
  "/guides/roblox-scripting-for-beginners": [
    "src/app/[locale]/(main)/guides/roblox-scripting-for-beginners/page.tsx",
  ],
  "/guides/what-is-luau": [
    "src/app/[locale]/(main)/guides/what-is-luau/page.tsx",
  ],
  "/guides/fix-common-luau-errors": [
    "src/app/[locale]/(main)/guides/fix-common-luau-errors/page.tsx",
  ],
  "/guides/learn-roblox-scripting-in-a-week": [
    "src/app/[locale]/(main)/guides/learn-roblox-scripting-in-a-week/page.tsx",
  ],
  "/faq": ["src/app/[locale]/(main)/faq/page.tsx"],
  "/quiz": [
    "src/app/[locale]/(main)/quiz/page.tsx",
    "src/lib/quiz-data.ts",
  ],
  "/quiz/daily": [
    "src/app/[locale]/(main)/quiz/daily/page.tsx",
    "src/lib/daily.ts",
    "src/lib/daily-debug.ts",
    "src/lib/daily-debug-answers.ts",
  ],
  "/quiz/drills": [
    "src/app/[locale]/(main)/quiz/drills/page.tsx",
    "src/lib/quiz-data.ts",
  ],
  "/showcase": [
    "src/app/[locale]/(main)/showcase/page.tsx",
    "src/lib/showcase.ts",
  ],
  "/privacy": [
    "src/app/[locale]/(main)/privacy/page.tsx",
    "src/i18n/legal-content.ts",
  ],
  "/terms": [
    "src/app/[locale]/(main)/terms/page.tsx",
    "src/i18n/legal-content.ts",
  ],
  "/contact": ["src/app/[locale]/(main)/contact/page.tsx"],
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function gitDate(relativePath) {
  if (!existsSync(path.join(root, relativePath))) {
    throw new Error(`Sitemap date source does not exist: ${relativePath}`);
  }
  const date = execFileSync(
    "git",
    ["log", "-1", "--format=%as", "--", relativePath],
    { cwd: root, encoding: "utf8" }
  ).trim();
  if (!DATE_RE.test(date)) {
    throw new Error(`No git commit date found for ${relativePath}`);
  }
  return date;
}

function maxDate(dates) {
  return dates.reduce((latest, date) => (date > latest ? date : latest), "");
}

const lastmod = {};

for (const [route, sources] of Object.entries(STATIC_ROUTES)) {
  lastmod[route] = maxDate(sources.map(gitDate));
}

for (const file of readdirSync(CONTENT_DIR).filter((name) => name.endsWith(".mdx"))) {
  const relative = path.join("content", "lessons", file);
  const raw = readFileSync(path.join(root, relative), "utf8").replace(/^\uFEFF/, "");
  const close = raw.indexOf("\n---", 3);
  const data = (close === -1 ? yaml.load(raw.slice(3)) : yaml.load(raw.slice(3, close))) ?? {};
  const slug = typeof data.slug === "string" ? data.slug : path.basename(file, ".mdx");
  lastmod[`/lessons/${slug}`] = gitDate(relative);
}

const sorted = Object.fromEntries(
  Object.entries(lastmod).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
);
writeFileSync(OUT, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(
  `[sitemap-dates] wrote ${Object.keys(sorted).length} routes to ${path.relative(root, OUT)}`
);
