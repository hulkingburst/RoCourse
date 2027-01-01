import { describe, expect, it } from "vitest";
import { courseSections } from "@content/course";
import { readLesson, readLessonMetas } from "@/lib/lesson-content";

/**
 * The closing "Next" line in a lesson body is prose, so nothing at runtime
 * compares it with the lesson graph. This test does: every lesson that has a
 * closing Next line must name its immediate next lesson in course order (the
 * same order the Next button uses) by the lesson name — the frontmatter title
 * before " — " — and must not name another lesson or section.
 *
 * Tests run with LF and CRLF checkouts (core.autocrlf=true), so every helper
 * normalizes line endings before it splits paragraphs or compares text.
 */

/** Matches the pointer clauses used by closing lines ("Next:", "Next up:", etc.). */
const NEXT_POINTER = /\bNext(?:\s+(?:up|lesson|section|and final lesson))?\s*[:—,-]/gi;
const NEXT_POINTER_PREFIX = /^\s*Next(?:\s+(?:up|lesson|section|and final lesson))?\s*[:—,-]\s*/i;
const TITLE_SEPARATOR = /\s+—\s+/;

function stripFormatting(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/\*\*|__|\*|`/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function normalize(value: string): string {
  return stripFormatting(value).toLowerCase();
}

/** The name part of a lesson title: the text before " — ". */
function lessonName(title: string): string {
  return normalize(title.split(TITLE_SEPARATOR)[0] ?? title);
}

function lessonNameRaw(title: string): string {
  return stripFormatting(title.split(TITLE_SEPARATOR)[0] ?? title);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-word phrase match on normalized text: "tools" does not match "toolset". */
function hasPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(phrase)}(?![a-z0-9])`).test(haystack);
}

/** Case-sensitive match used to notice a title-cased lesson name in rationale prose. */
function hasExactPhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  return new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(phrase)}(?![A-Za-z0-9])`).test(haystack);
}

function firstClause(value: string): string {
  return value.split(/[,;.]/)[0].trim();
}

/**
 * The part of the pointer clause that names the lesson: the first clause on
 * the side of " — " that carries the next lesson's name. Older one-sentence
 * lines put the name after the dash ("... — typed Luau."), while most lines
 * put it first ("Next: Tools — ...").
 */
function namedClause(pointer: string, nextName: string): string {
  const body = pointer.replace(NEXT_POINTER_PREFIX, "");
  const [before, ...rest] = body.split(TITLE_SEPARATOR);
  if (rest.length > 0) {
    const after = rest.join(" — ");
    if (hasPhrase(normalize(before), nextName)) return firstClause(before);
    if (hasPhrase(normalize(after), nextName)) return firstClause(after);
    return firstClause(before);
  }
  return firstClause(body);
}

/**
 * The closing Next pointer of a lesson body: the last plain-prose paragraph
 * that contains a "Next..." pointer, trimmed to the pointer clause so earlier
 * summary sentences do not count as lesson references.
 */
function closingPointer(content: string): string | null {
  const text = content
    .replace(/\r\n?/g, "\n")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/<\/?Step[^>]*>/g, "");
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  for (let index = paragraphs.length - 1; index >= 0; index--) {
    const paragraph = paragraphs[index];
    if (/^<[A-Za-z]/.test(paragraph)) continue;
    const matches = [...paragraph.matchAll(NEXT_POINTER)];
    if (matches.length === 0) continue;
    const start = matches[matches.length - 1].index ?? 0;
    return paragraph.slice(start).replace(/\s+/g, " ").trim();
  }
  return null;
}

describe("lesson closing Next lines", () => {
  const metas = readLessonMetas();
  const lessons = metas.map((meta) => ({
    slug: meta.slug,
    title: meta.title,
    name: lessonName(meta.title),
    rawName: lessonNameRaw(meta.title),
    full: normalize(meta.title),
  }));
  const nameCounts = new Map<string, number>();
  for (const lesson of lessons) {
    nameCounts.set(lesson.name, (nameCounts.get(lesson.name) ?? 0) + 1);
  }
  const sectionTitles = courseSections.map((section) => ({
    title: section.title,
    normalized: normalize(section.title),
  }));

  it("every closing Next line names the immediate next lesson and nothing else", () => {
    const failures: string[] = [];

    for (let index = 0; index < metas.length; index++) {
      const meta = metas[index];
      const next = metas[index + 1];
      if (!next) continue;

      const content = readLesson(meta.slug)?.content;
      if (!content) {
        failures.push(`${meta.slug}: lesson body could not be read`);
        continue;
      }
      const pointer = closingPointer(content);
      if (!pointer) continue;

      const line = normalize(pointer);
      const rawLine = stripFormatting(pointer);
      const nextName = lessonName(next.title);
      const nextFull = normalize(next.title);
      const nextSection = normalize(next.sectionTitle);

      // 1. The pointer must contain the next lesson's name (the text before
      // " — "). Matching only the description half is not enough.
      if (!hasPhrase(line, nextName)) {
        failures.push(
          `${meta.slug}: closing line must name "${nextName}" from "${next.title}" (next: ${next.slug}), got: ${pointer}`
        );
        continue;
      }

      // Shared names ("Recap", "Bug hunt", "Drag and drop", "Players") need
      // the full title so the line names this lesson, not a namesake.
      if ((nameCounts.get(nextName) ?? 0) > 1 && !hasPhrase(line, nextFull)) {
        failures.push(
          `${meta.slug}: closing line must use the full title "${next.title}" (next: ${next.slug}), got: ${pointer}`
        );
        continue;
      }

      const titleClause = normalize(namedClause(pointer, nextName));

      // 2. No other lesson may be named. Every other lesson's name part is
      // included, single-word names too. Title-position names are compared
      // without case; elsewhere only the title's own casing counts, so words
      // like "tools" or "loops" in the rationale are not mistaken for lessons.
      for (const other of lessons) {
        if (other.slug === next.slug || other.slug === meta.slug) continue;
        if (!other.name) continue;
        if (nextFull.includes(other.name) || nextSection.includes(other.name)) continue;

        const namedInTitle = hasPhrase(titleClause, other.name);
        const titleCasedInProse = hasExactPhrase(rawLine, other.rawName);
        const fullTitle = other.full !== other.name && hasPhrase(line, other.full);
        if (namedInTitle || titleCasedInProse || fullTitle) {
          failures.push(
            `${meta.slug}: closing line names "${other.title}" (${other.slug}) instead of next lesson "${next.title}" (${next.slug}): ${pointer}`
          );
          break;
        }
      }

      for (const section of sectionTitles) {
        if (section.normalized === nextSection) continue;
        if (nextFull.includes(section.normalized)) continue;
        if (section.normalized.length >= 5 && hasPhrase(line, section.normalized)) {
          failures.push(
            `${meta.slug}: closing line names section "${section.title}" but the next lesson is "${next.slug}" in "${next.sectionTitle}": ${pointer}`
          );
        }
      }
    }

    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("keeps each pinned closing line naming its real next lesson", () => {
    const fixed = [
      { slug: "teams", nextSlug: "proximity-prompt" },
      { slug: "proximity-prompt", nextSlug: "bug-hunt-systems" },
      { slug: "shop-ui", nextSlug: "ui-menus" },
      { slug: "controller-support", nextSlug: "quest-systems" },
      { slug: "common-errors", nextSlug: "optimization" },
      { slug: "recap-objects", nextSlug: "publishing" },
      { slug: "teleporting", nextSlug: "tools" },
      { slug: "remotefunctions", nextSlug: "global-leaderboard" },
      { slug: "monetization", nextSlug: "loading-screen" },
    ];

    for (const { slug, nextSlug } of fixed) {
      const index = metas.findIndex((meta) => meta.slug === slug);
      expect(index, `${slug} is a lesson`).toBeGreaterThanOrEqual(0);
      const next = metas[index + 1];
      expect(next?.slug, `${slug} is followed by ${nextSlug}`).toBe(nextSlug);

      const pointer = closingPointer(readLesson(slug)?.content ?? "");
      expect(pointer, `${slug} has a closing Next line`).not.toBeNull();
      const line = normalize(pointer ?? "");
      expect(hasPhrase(line, normalize(next!.title)), `${slug} names ${next!.title}`).toBe(true);
      expect(hasPhrase(line, lessonName(next!.title)), `${slug} names the next lesson name`).toBe(
        true
      );
    }
  });
});
