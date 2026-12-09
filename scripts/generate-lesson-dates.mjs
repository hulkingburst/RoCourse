/**
 * Writes `scripts/lesson-add-dates.json`: the slug → date each lesson file was
 * first added to the repository (from `git log --diff-filter=A`).
 *
 * The section-certificate backfill needs those dates to tell which lessons a
 * learner's section had at the time they finished it. The map is committed so
 * the backfill stays reproducible without walking history on every run; re-run
 * this script after adding a lesson.
 *
 *   node scripts/generate-lesson-dates.mjs
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTENT_DIR = path.join(root, "content", "lessons");
const OUT = path.join(root, "scripts", "lesson-add-dates.json");

const dates = {};
for (const file of readdirSync(CONTENT_DIR).filter((name) => name.endsWith(".mdx"))) {
  const relative = path.join("content", "lessons", file);
  const raw = readFileSync(path.join(root, relative), "utf8").replace(/^\uFEFF/, "");
  const close = raw.indexOf("\n---", 3);
  const data = (close === -1 ? yaml.load(raw.slice(3)) : yaml.load(raw.slice(3, close))) ?? {};
  const slug = typeof data.slug === "string" ? data.slug : path.basename(file, ".mdx");
  const added = execFileSync(
    "git",
    ["log", "--diff-filter=A", "--format=%as", "-1", "--", relative],
    { cwd: root, encoding: "utf8" }
  ).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(added)) {
    throw new Error(`No add date found for ${relative}`);
  }
  dates[slug] = added;
}

const sorted = Object.fromEntries(Object.entries(dates).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(OUT, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`[lesson-dates] wrote ${Object.keys(sorted).length} lessons to ${path.relative(root, OUT)}`);
