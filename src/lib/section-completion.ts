import type { LessonRecord } from "@/lib/progress-store";

/**
 * Figures out the latest completion timestamp for a set of lesson slugs from a
 * progress blob. A section counts as complete only when every one of its
 * lessons has a completion date; the section's date is the latest of them.
 *
 * Pure and client-safe (no filesystem or database access) so both the server
 * certificate logic and the client profile UI can share it.
 */
export function computeSectionCompletion(
  slugs: readonly string[],
  lessons: Record<string, LessonRecord> | null | undefined
): string | null {
  if (!lessons || slugs.length === 0) return null;
  let latest: string | null = null;
  for (const slug of slugs) {
    const record = lessons[slug];
    // A skipped step or a skipped lesson leaves the lesson incomplete even if a
    // completion date was recorded earlier, so the section does not count it.
    if (
      !record ||
      !record.completedAt ||
      record.skipped ||
      (record.skippedSteps?.length ?? 0) > 0
    ) {
      return null;
    }
    if (latest === null || record.completedAt > latest) {
      latest = record.completedAt;
    }
  }
  return latest;
}

export interface CompletedSection {
  sectionId: string;
  title: string;
  completedAt: string;
}

export interface SectionSlugList {
  id: string;
  title: string;
  slugs: readonly string[];
}

export interface AlmostCompleteSection {
  sectionId: string;
  title: string;
  /** Lessons in the section that have no completion, in course order. */
  missing: { slug: string; title: string }[];
}

/**
 * Sections that are one lesson short of a certificate. Used by the certificate
 * empty state to name the section (and lesson) the learner is closest to
 * finishing, instead of a generic "keep going".
 */
export function findAlmostCompleteSections(
  sections: readonly {
    id: string;
    title: string;
    lessons: readonly { slug: string; title: string }[];
  }[],
  lessons: Record<string, LessonRecord> | null | undefined,
  maxMissing = 1
): AlmostCompleteSection[] {
  if (!lessons) return [];
  const out: AlmostCompleteSection[] = [];
  for (const section of sections) {
    if (section.lessons.length === 0) continue;
    const missing = section.lessons.filter((lesson) => {
      const record = lessons[lesson.slug];
      return (
        !record?.completedAt ||
        record.skipped === true ||
        (record.skippedSteps?.length ?? 0) > 0
      );
    });
    if (missing.length > 0 && missing.length <= maxMissing) {
      out.push({
        sectionId: section.id,
        title: section.title,
        missing: missing.map((lesson) => ({
          slug: lesson.slug,
          title: lesson.title,
        })),
      });
    }
  }
  return out;
}

/** Returns the sections whose lessons are all complete, in course order. */
export function collectCompletedSections(
  sections: readonly SectionSlugList[],
  lessons: Record<string, LessonRecord> | null | undefined
): CompletedSection[] {
  const completed: CompletedSection[] = [];
  for (const section of sections) {
    const completedAt = computeSectionCompletion(section.slugs, lessons);
    if (completedAt !== null) {
      completed.push({
        sectionId: section.id,
        title: section.title,
        completedAt,
      });
    }
  }
  return completed;
}