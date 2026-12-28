import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { courseSections } from "@content/course";
import { slugify } from "@/lib/utils";
import { gradedActivitySteps } from "@/lib/steps";
import { extractProseSentences } from "@/lib/lesson-prose";
import type {
  Heading,
  Lesson,
  LessonFrontmatter,
  LessonMeta,
  SearchEntry,
} from "@/lib/types";

/**
 * Reading and deriving lesson metadata straight from `content/lessons/*.mdx`.
 *
 * This module is the only place that knows how a lesson file becomes a
 * `LessonMeta`, a heading list, or a search entry. `src/lib/lessons.ts` exposes
 * the cached, runtime-facing API on top of it, and
 * `scripts/generate-content-snapshot.mjs` reuses the very same functions to
 * bake the embedded fallback — so there is exactly one parser, never two that
 * can drift apart.
 *
 * Everything here needs a real filesystem, which Cloudflare Workers does not
 * have (OpenNext serves from a read-only bundle). Callers that may run on
 * Workers must go through `lessons.ts`, which falls back to the generated
 * snapshot when these throw.
 */

/** Absolute path to the lesson files on hosts that have a filesystem. */
const CONTENT_DIR = path.join(process.cwd(), "content", "lessons");

/** Slugs come from the URL, so keep them strictly safe for path building. */
const SAFE_SLUG_RE = /^[a-z0-9-]+$/i;

interface LessonFile {
  fileName: string;
  raw: string;
}

/**
 * Lesson frontmatter helpers.
 *
 * Every lesson file is one YAML block between `---` fences followed by the MDX
 * body, so the split is done here and the block handed to `js-yaml` — the YAML
 * parser the app already ships — instead of to a frontmatter package that
 * carries a second, differently-versioned YAML parser of its own.
 */

const FRONTMATTER_FENCE = "---";

/** Parses a YAML block, treating an empty or non-object document as no data. */
function parseYaml(block: string): Record<string, unknown> {
  const parsed = yaml.load(block);
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

/** Splits a lesson file into its frontmatter data and its MDX body. */
function splitFrontmatter(raw: string): { data: Record<string, unknown>; content: string } {
  // A UTF-8 BOM must not hide the opening fence.
  const source = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  if (!source.startsWith(FRONTMATTER_FENCE) || source[FRONTMATTER_FENCE.length] === "-") {
    return { data: {}, content: source };
  }

  const rest = source.slice(FRONTMATTER_FENCE.length);
  const closeIndex = rest.indexOf(`\n${FRONTMATTER_FENCE}`);
  if (closeIndex === -1) {
    return { data: parseYaml(rest), content: "" };
  }

  let content = rest.slice(closeIndex + FRONTMATTER_FENCE.length + 1);
  if (content.startsWith("\r")) content = content.slice(1);
  if (content.startsWith("\n")) content = content.slice(1);
  return { data: parseYaml(rest.slice(0, closeIndex)), content };
}

/** Frontmatter data for a lesson file — what `normalizeMeta` consumes. */
function parseFrontmatter(raw: string): Record<string, unknown> {
  return splitFrontmatter(raw).data;
}

/**
 * Renders one frontmatter objective as text.
 *
 * Objectives are normally strings, but YAML silently turns an unquoted
 * `key: value` item into a mapping — `- Read the error: script, line` becomes
 * `{ "Read the error": "script, line" }` — and `String()` on that renders
 * `[object Object]` on every page that lists objectives. Mappings are spelled
 * out as `key: value` here so a parser-level surprise stays readable instead of
 * leaking a serializer artefact. The content itself should still quote those
 * lines; `scripts/check-content.mjs` fails the build when it doesn't.
 */
function objectiveText(item: unknown): string {
  if (typeof item === "string") return item;
  if (Array.isArray(item)) return item.map(objectiveText).join(", ");
  if (item !== null && typeof item === "object") {
    return Object.entries(item as Record<string, unknown>)
      .map(([key, value]) => `${key}: ${objectiveText(value)}`)
      .join("; ");
  }
  return item === null || item === undefined ? "" : String(item);
}

function normalizeMeta(
  data: Record<string, unknown>,
  fileName: string
): LessonFrontmatter {
  const section = courseSections.find((s) => s.id === data.sectionId);
  if (!section) {
    throw new Error(
      `Lesson "${fileName}" references unknown sectionId "${String(data.sectionId)}". ` +
        `Valid sections: ${courseSections.map((s) => s.id).join(", ")}.`
    );
  }
  if (!data.slug || !data.title) {
    throw new Error(
      `Lesson "${fileName}" is missing required frontmatter fields "slug" or "title".`
    );
  }

  return {
    slug: String(data.slug),
    title: String(data.title),
    description: String(data.description ?? ""),
    sectionId: section.id,
    order: Number(data.order ?? 0),
    difficulty: (data.difficulty as LessonMeta["difficulty"]) ?? "beginner",
    estimatedMinutes: Number(data.estimatedMinutes ?? 10),
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    objectives: Array.isArray(data.objectives)
      ? data.objectives.map(objectiveText)
      : [],
    prerequisites: Array.isArray(data.prerequisites)
      ? data.prerequisites.map(String)
      : [],
    keywords: Array.isArray(data.keywords) ? data.keywords.map(String) : [],
  };
}

function stripFencedBlocks(source: string): string {
  return source.replace(/```[\s\S]*?```/g, "");
}

function extractHeadings(source: string): Heading[] {
  const stripped = stripFencedBlocks(source);
  const headings: Heading[] = [];
  const seen = new Map<string, number>();
  const pattern = /^(#{1,3})\s+(.+)$/gm;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(stripped)) !== null) {
    const level = match[1].length;
    const rawText = match[2]
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*/g, "")
      .trim();
    let id = slugify(rawText) || "section";
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    if (count > 0) id = `${id}-${count + 1}`;
    headings.push({ id, text: rawText, level });
  }

  return headings;
}

function toMeta(file: LessonFile): LessonMeta {
  const base = normalizeMeta(parseFrontmatter(file.raw), file.fileName);
  const section = courseSections.find((s) => s.id === base.sectionId)!;
  const activitySteps = gradedActivitySteps(file.raw);
  return {
    ...base,
    sectionTitle: section.title,
    sectionOrder: section.order,
    activityCount: activitySteps.length,
    activitySteps,
  };
}

/** Course order: the section's order first, then the lesson's within it. */
function byCourseOrder(a: LessonMeta, b: LessonMeta): number {
  return a.sectionOrder === b.sectionOrder
    ? a.order - b.order
    : a.sectionOrder - b.sectionOrder;
}

/** Sorted names of every lesson file on disk. Throws when unreadable. */
export function listLessonFiles(): string[] {
  return fs
    .readdirSync(CONTENT_DIR)
    .filter((file) => file.endsWith(".mdx"))
    .sort();
}

/** Every lesson file's name and raw source, in `listLessonFiles()` order. */
function readAllLessonFiles(): LessonFile[] {
  return listLessonFiles().map((fileName) => ({
    fileName,
    raw: fs.readFileSync(path.join(CONTENT_DIR, fileName), "utf8"),
  }));
}

/** Reads one lesson file by slug, or null when the slug is unknown/unsafe. */
function readLessonFile(slug: string): LessonFile | null {
  if (!SAFE_SLUG_RE.test(slug)) return null;
  const fileName = `${slug}.mdx`;
  const filePath = path.join(CONTENT_DIR, fileName);
  if (!fs.existsSync(filePath)) return null;
  return { raw: fs.readFileSync(filePath, "utf8"), fileName };
}

/** One full lesson — raw MDX, derived meta, and headings — read from disk. */
export function readLesson(slug: string): Lesson | null {
  const file = readLessonFile(slug);
  if (!file) return null;
  const { content } = splitFrontmatter(file.raw);
  return {
    meta: toMeta(file),
    content,
    headings: extractHeadings(file.raw),
  };
}

/** Lesson metas in course order, read from disk. */
export function readLessonMetas(): LessonMeta[] {
  return readAllLessonFiles().map(toMeta).sort(byCourseOrder);
}

/** Search entries for every lesson, read from disk, in file-name order. */
export function readSearchEntries(): SearchEntry[] {
  return readAllLessonFiles().map((file) =>
    toSearchEntry(
      toMeta(file),
      extractHeadings(file.raw),
      extractProseSentences(splitFrontmatter(file.raw).content)
    )
  );
}

/** The search entry for one lesson — shared by the disk and snapshot paths. */
export function toSearchEntry(
  meta: LessonMeta,
  headings: Heading[],
  body: string[]
): SearchEntry {
  return {
    slug: meta.slug,
    title: meta.title,
    description: meta.description,
    sectionId: meta.sectionId,
    sectionTitle: meta.sectionTitle,
    difficulty: meta.difficulty,
    estimatedMinutes: meta.estimatedMinutes,
    tags: meta.tags,
    keywords: meta.keywords ?? [],
    headings: headings.map((heading) => heading.text),
    body,
  };
}

/**
 * Everything the app needs to answer content questions with no filesystem:
 * every lesson's meta, its headings and its searchable prose sentences, keyed
 * by slug. Raw MDX source is deliberately excluded (lesson bodies are
 * statically generated), but the plain sentences — prose and inline code, no
 * code samples — are kept so search can match inside lesson text without a
 * filesystem.
 */
export interface ContentSnapshot {
  metas: LessonMeta[];
  /**
   * Headings per lesson slug. Search re-sorts by slug to match the on-disk
   * `listLessonFiles()` (alphabetical) order, so results rank identically on
   * both hosting targets.
   */
  headings: Record<string, Heading[]>;
  /**
   * Prose and inline-code sentences per lesson slug, in reading order, for
   * body search. Built by `extractProseSentences` in `src/lib/lesson-prose.ts`.
   */
  bodies: Record<string, string[]>;
}

/**
 * Builds the snapshot from the lesson files on disk. Called by the snapshot
 * generator at build time; deterministic output so regenerating without a
 * content change produces a byte-identical file.
 */
export function buildContentSnapshot(): ContentSnapshot {
  const files = readAllLessonFiles();
  const headings: Record<string, Heading[]> = {};
  const bodies: Record<string, string[]> = {};
  for (const file of files) {
    const slug = String(parseFrontmatter(file.raw).slug);
    headings[slug] = extractHeadings(file.raw);
    bodies[slug] = extractProseSentences(splitFrontmatter(file.raw).content);
  }

  return { metas: files.map(toMeta).sort(byCourseOrder), headings, bodies };
}
