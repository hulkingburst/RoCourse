import { courseSections } from "@content/course";
import type { CourseSection, Difficulty, LessonMeta } from "@/lib/types";

/**
 * Discovery filters for the lessons page.
 *
 * The filter state lives in the URL query string (`section`, `difficulty`,
 * `length`, `status`) so a filtered view can be shared, bookmarked, reloaded
 * and restored with the browser Back button. Empty string means "no filter".
 *
 * Everything here is pure and dependency-free so the server page, the client
 * list and the unit tests agree on what a filter means.
 */

export type LessonLengthFilter = "" | "short" | "medium" | "long";
export type LessonStatusFilter = "" | "not-started" | "in-progress" | "done";

export interface LessonFilters {
  /** Section id from `content/course.ts`, or "" for all sections. */
  section: string;
  difficulty: Difficulty | "";
  length: LessonLengthFilter;
  status: LessonStatusFilter;
}

/** The shape Next passes to a page: a query string, URLSearchParams or an object. */
export type LessonsFilterInput =
  | URLSearchParams
  | string
  | Record<string, string | string[] | undefined>;

/** Only the saved fields the status filter needs. */
export interface LessonProgressRecord {
  completedAt?: string | null;
  skipped?: boolean;
  skippedSteps?: number[];
}

export type LessonProgressBySlug = Record<string, LessonProgressRecord | undefined>;

export const DEFAULT_LESSON_FILTERS: LessonFilters = {
  section: "",
  difficulty: "",
  length: "",
  status: "",
};

const DIFFICULTIES: readonly Difficulty[] = ["beginner", "intermediate", "advanced"];
const LENGTHS: readonly Exclude<LessonLengthFilter, "">[] = ["short", "medium", "long"];
const STATUSES: readonly Exclude<LessonStatusFilter, "">[] = [
  "not-started",
  "in-progress",
  "done",
];

const SECTION_IDS = new Set(courseSections.map((section) => section.id));

function isDifficulty(value: string): value is Difficulty {
  return (DIFFICULTIES as readonly string[]).includes(value);
}

function isLength(value: string): value is Exclude<LessonLengthFilter, ""> {
  return (LENGTHS as readonly string[]).includes(value);
}

function isStatus(value: string): value is Exclude<LessonStatusFilter, ""> {
  return (STATUSES as readonly string[]).includes(value);
}

function cleanFilters(raw: {
  section?: string | null;
  difficulty?: string | null;
  length?: string | null;
  status?: string | null;
}): LessonFilters {
  const section = (raw.section ?? "").trim();
  const difficulty = (raw.difficulty ?? "").trim();
  const length = (raw.length ?? "").trim();
  const status = (raw.status ?? "").trim();
  return {
    section: SECTION_IDS.has(section) ? section : "",
    difficulty: isDifficulty(difficulty) ? difficulty : "",
    length: isLength(length) ? length : "",
    status: isStatus(status) ? status : "",
  };
}

function toSearchParams(input: LessonsFilterInput): URLSearchParams {
  if (input instanceof URLSearchParams) return input;
  if (typeof input === "string") {
    return new URLSearchParams(input.startsWith("?") ? input.slice(1) : input);
  }
  const params = new URLSearchParams();
  for (const [key, raw] of Object.entries(input)) {
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value === "string") params.set(key, value);
  }
  return params;
}

/**
 * Reads filters from a URL query string or Next's `searchParams` object.
 * Unknown or malformed values are ignored, so a stale link never breaks the
 * page and falls back to the full list.
 */
export function parseLessonFilters(input?: LessonsFilterInput): LessonFilters {
  if (input === undefined) return { ...DEFAULT_LESSON_FILTERS };
  const params = toSearchParams(input);
  return cleanFilters({
    section: params.get("section"),
    difficulty: params.get("difficulty"),
    length: params.get("length"),
    status: params.get("status"),
  });
}

/** Writes active filters as a query string without the leading "?". */
export function serializeLessonFilters(filters: LessonFilters): string {
  const clean = cleanFilters(filters);
  const params = new URLSearchParams();
  if (clean.section) params.set("section", clean.section);
  if (clean.difficulty) params.set("difficulty", clean.difficulty);
  if (clean.length) params.set("length", clean.length);
  if (clean.status) params.set("status", clean.status);
  return params.toString();
}

/** The lessons path with the filters, or the bare path when none are active. */
export function buildLessonsHref(filters: LessonFilters): string {
  const query = serializeLessonFilters(filters);
  return query ? `/lessons?${query}` : "/lessons";
}

export function hasActiveLessonFilters(filters: LessonFilters): boolean {
  const clean = cleanFilters(filters);
  return Boolean(clean.section || clean.difficulty || clean.length || clean.status);
}

/** A fresh default filter state (all four filters set to "all"). */
export function resetLessonFilters(): LessonFilters {
  return { ...DEFAULT_LESSON_FILTERS };
}

/** Lesson length buckets: up to 5 minutes, 6–10 minutes, 11 minutes or more. */
export function lessonLength(minutes: number): Exclude<LessonLengthFilter, ""> {
  if (minutes <= 5) return "short";
  if (minutes <= 10) return "medium";
  return "long";
}

/**
 * Status of one lesson from its saved record. "done" uses the same rule as
 * `isLessonComplete`: a completion date, no lesson skip, and no skipped step.
 * A record exists as soon as the learner opens the lesson.
 */
export function lessonFilterStatus(
  record: LessonProgressRecord | undefined
): Exclude<LessonStatusFilter, ""> {
  if (!record) return "not-started";
  const complete =
    record.completedAt != null &&
    !record.skipped &&
    (record.skippedSteps?.length ?? 0) === 0;
  return complete ? "done" : "in-progress";
}

/** True when one lesson passes every active filter (filters combine with AND). */
export function matchesLessonFilters(
  lesson: Pick<LessonMeta, "slug" | "sectionId" | "difficulty" | "estimatedMinutes">,
  filters: LessonFilters,
  progress: LessonProgressBySlug = {}
): boolean {
  const clean = cleanFilters(filters);
  if (clean.section && lesson.sectionId !== clean.section) return false;
  if (clean.difficulty && lesson.difficulty !== clean.difficulty) return false;
  if (clean.length && lessonLength(lesson.estimatedMinutes) !== clean.length) return false;
  if (clean.status && lessonFilterStatus(progress[lesson.slug]) !== clean.status) return false;
  return true;
}

/**
 * Applies the filters to the course outline. The input is never changed.
 * With no active filter every section is returned as-is; with a filter,
 * sections that have no matching lesson are left out.
 */
export function filterCourseSections(
  sections: CourseSection[],
  filters: LessonFilters,
  progress: LessonProgressBySlug = {}
): CourseSection[] {
  const clean = cleanFilters(filters);
  const active = Boolean(clean.section || clean.difficulty || clean.length || clean.status);
  const result: CourseSection[] = [];
  for (const section of sections) {
    const lessons = section.lessons.filter((lesson) =>
      matchesLessonFilters(lesson, clean, progress)
    );
    if (active && lessons.length === 0) continue;
    result.push(lessons.length === section.lessons.length ? section : { ...section, lessons });
  }
  return result;
}

/** Number of lessons currently visible in a filtered course outline. */
export function countLessonsInSections(sections: CourseSection[]): number {
  return sections.reduce((sum, section) => sum + section.lessons.length, 0);
}

/**
 * Status depends on progress saved in the browser, which the server cannot
 * see. Until the client knows that progress, the status filter is left out so
 * the server HTML and the first client render agree.
 */
export function filtersWithKnownProgress(
  filters: LessonFilters,
  progressKnown: boolean
): LessonFilters {
  const clean = cleanFilters(filters);
  if (progressKnown) return clean;
  return { ...clean, status: "" };
}
