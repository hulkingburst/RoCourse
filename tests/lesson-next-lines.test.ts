import { describe, expect, it } from "vitest";
import { courseSections } from "@content/course";
import { readLesson, readLessonMetas } from "@/lib/lesson-content";

/**
 * The closing "Next" line in a lesson body is prose, so nothing at runtime
 * compares it with the lesson graph. These tests do: every lesson that has a
 * closing Next line must name its immediate next lesson in course order (the
 * same order the Next button uses) and must not point at another lesson or
 * section.
 */

/** Matches the pointer clauses used by closing lines ("Next:", "Next up:", etc.). */
const NEXT_POINTER = /\bNext(?:\s+(?:up|lesson|section|and final lesson))?\s*[:\-—,]/gi;

function normalize(value: string): string {
  return value
    .replace(/\*\*|__|\*|`/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Every searchable form of a lesson title: full title and both halves of "Name — why". */
function titleParts(title: string): string[] {
  const full = normalize(title);
  const parts = full
    .split(/\s+—\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return Array.from(new Set([full, ...parts]));
}

/**
 * The closing Next pointer of a lesson body: the last plain-prose paragraph
 * that contains a "Next..." pointer, trimmed to the pointer clause so earlier
 * summary sentences do not count as lesson references.
 */
function closingPointer(content: string): string | null {
  const text = content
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
  const partCounts = new Map<string, number>();
  for (const meta of metas) {
    for (const part of titleParts(meta.title)) {
      partCounts.set(part, (partCounts.get(part) ?? 0) + 1);
    }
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
      const nextFull = normalize(next.title);
      const nextSection = normalize(next.sectionTitle);

      // A title half ("Recap" or "Bug hunt") only identifies a lesson when it
      // is unique; for shared halves the full frontmatter title is required.
      const namesNext = titleParts(next.title).some((part) => {
        if (part.length < 3) return false;
        if (part !== nextFull && partCounts.get(part) !== 1) return false;
        return line.includes(part);
      });

      if (!namesNext) {
        failures.push(
          `${meta.slug}: closing line must name "${next.title}" (next: ${next.slug}), got: ${pointer}`
        );
        continue;
      }

      for (const section of sectionTitles) {
        if (section.normalized === nextSection) continue;
        if (nextFull.includes(section.normalized)) continue;
        if (section.normalized.length >= 5 && line.includes(section.normalized)) {
          failures.push(
            `${meta.slug}: closing line names section "${section.title}" but the next lesson is "${next.slug}" in "${next.sectionTitle}": ${pointer}`
          );
        }
      }

      for (const other of metas) {
        // Mentioning the lesson just finished is fine; only a different lesson
        // is a wrong pointer.
        if (other.slug === next.slug || other.slug === meta.slug) continue;
        const otherFull = normalize(other.title);
        const references = [
          otherFull,
          ...titleParts(other.title).filter(
            (part) =>
              part !== otherFull &&
              part.length >= 5 &&
              part.includes(" ") &&
              !/^(?:the|a|an) /.test(part) &&
              partCounts.get(part) === 1
          ),
        ];
        for (const part of references) {
          if (part.length < 5) continue;
          if (nextFull.includes(part) || nextSection.includes(part)) continue;
          if (line.includes(part)) {
            failures.push(
              `${meta.slug}: closing line names "${other.title}" (${other.slug}) instead of next lesson "${next.title}" (${next.slug}): ${pointer}`
            );
            break;
          }
        }
      }
    }

    expect(failures, failures.join("\n")).toEqual([]);
  });
});
