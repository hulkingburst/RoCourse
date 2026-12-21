import { describe, expect, it } from "vitest";
import { courseSections } from "@content/course";
import type { CourseSection, LessonMeta } from "@/lib/types";
import {
  DEFAULT_LESSON_FILTERS,
  buildLessonsHref,
  countLessonsInSections,
  filterCourseSections,
  filtersWithKnownProgress,
  hasActiveLessonFilters,
  lessonFilterStatus,
  lessonLength,
  matchesLessonFilters,
  parseLessonFilters,
  resetLessonFilters,
  serializeLessonFilters,
  type LessonFilters,
  type LessonProgressRecord,
} from "@/lib/lesson-filters";

function meta(partial: Partial<LessonMeta> & { slug: string }): LessonMeta {
  return {
    title: partial.slug,
    description: "",
    sectionId: "data",
    order: 1,
    difficulty: "beginner",
    estimatedMinutes: 5,
    tags: [],
    objectives: [],
    prerequisites: [],
    keywords: [],
    sectionTitle: "Player Data & Security",
    sectionOrder: 2,
    activityCount: 0,
    activitySteps: [],
    ...partial,
  };
}

const SECTIONS: CourseSection[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    description: "",
    order: 0,
    lessons: [
      meta({
        slug: "welcome",
        sectionId: "getting-started",
        estimatedMinutes: 3,
        order: 1,
      }),
      meta({
        slug: "installing-studio",
        sectionId: "getting-started",
        estimatedMinutes: 5,
        order: 2,
      }),
    ],
  },
  {
    id: "data",
    title: "Player Data & Security",
    description: "",
    order: 2,
    lessons: [
      meta({ slug: "leaderstats", sectionId: "data", estimatedMinutes: 5, order: 1 }),
      meta({
        slug: "save-loop",
        sectionId: "data",
        difficulty: "intermediate",
        estimatedMinutes: 8,
        order: 2,
      }),
      meta({
        slug: "data-security",
        sectionId: "data",
        difficulty: "intermediate",
        estimatedMinutes: 10,
        order: 3,
      }),
      meta({
        slug: "final-project",
        sectionId: "data",
        difficulty: "advanced",
        estimatedMinutes: 160,
        order: 4,
      }),
    ],
  },
];

const COMPLETED: LessonProgressRecord = {
  completedAt: "2026-12-20T10:00:00.000Z",
  skipped: false,
  skippedSteps: [],
};

const IN_PROGRESS: LessonProgressRecord = {
  completedAt: null,
  skipped: false,
  skippedSteps: [],
};

function slugs(sections: CourseSection[]): string[] {
  return sections.flatMap((section) => section.lessons.map((lesson) => lesson.slug));
}

describe("lesson filter URL state", () => {
  it("returns the default state and shows the full list with no query", () => {
    expect(parseLessonFilters(undefined)).toEqual(DEFAULT_LESSON_FILTERS);
    expect(parseLessonFilters(new URLSearchParams())).toEqual(DEFAULT_LESSON_FILTERS);
    expect(parseLessonFilters({})).toEqual(DEFAULT_LESSON_FILTERS);
    expect(serializeLessonFilters(DEFAULT_LESSON_FILTERS)).toBe("");
    expect(buildLessonsHref(DEFAULT_LESSON_FILTERS)).toBe("/lessons");
    expect(hasActiveLessonFilters(DEFAULT_LESSON_FILTERS)).toBe(false);
    expect(slugs(filterCourseSections(SECTIONS, DEFAULT_LESSON_FILTERS))).toEqual([
      "welcome",
      "installing-studio",
      "leaderstats",
      "save-loop",
      "data-security",
      "final-project",
    ]);
  });

  it("parses all four filters and writes them back in a stable order", () => {
    const filters = parseLessonFilters(
      "?section=data&difficulty=intermediate&length=medium&status=in-progress"
    );
    expect(filters).toEqual({
      section: "data",
      difficulty: "intermediate",
      length: "medium",
      status: "in-progress",
    });
    expect(hasActiveLessonFilters(filters)).toBe(true);
    expect(serializeLessonFilters(filters)).toBe(
      "section=data&difficulty=intermediate&length=medium&status=in-progress"
    );
    expect(buildLessonsHref(filters)).toBe(
      "/lessons?section=data&difficulty=intermediate&length=medium&status=in-progress"
    );
  });

  it("reads Next searchParams objects and takes the first repeated value", () => {
    expect(
      parseLessonFilters({
        section: ["data", "getting-started"],
        difficulty: "advanced",
        length: undefined,
        status: "done",
      })
    ).toEqual({ section: "data", difficulty: "advanced", length: "", status: "done" });
    expect(parseLessonFilters(new URLSearchParams("?section=%20data%20&status=done"))).toEqual({
      section: "data",
      difficulty: "",
      length: "",
      status: "done",
    });
  });

  it("ignores values it does not recognise instead of breaking the list", () => {
    expect(
      parseLessonFilters({
        section: "not-a-section",
        difficulty: "expert",
        length: "forever",
        status: "paused",
      })
    ).toEqual(DEFAULT_LESSON_FILTERS);
    const raw = {
      section: "not-a-section",
      difficulty: "beginner",
      length: "",
      status: "paused",
    } as unknown as LessonFilters;
    expect(serializeLessonFilters(raw)).toBe("difficulty=beginner");
  });

  it("accepts every section id from the course outline", () => {
    for (const section of courseSections) {
      expect(parseLessonFilters({ section: section.id }).section).toBe(section.id);
    }
  });

  it("resets back to the bare lessons URL", () => {
    const filtered = parseLessonFilters("?section=data&status=done");
    const reset = resetLessonFilters();
    expect(reset).toEqual(DEFAULT_LESSON_FILTERS);
    expect(reset).not.toBe(DEFAULT_LESSON_FILTERS);
    expect(buildLessonsHref({ ...filtered, ...reset })).toBe("/lessons");
    expect(parseLessonFilters(serializeLessonFilters(reset))).toEqual(DEFAULT_LESSON_FILTERS);
  });
});

describe("lesson length and status", () => {
  it("buckets lesson minutes into short, medium and long", () => {
    expect(lessonLength(3)).toBe("short");
    expect(lessonLength(5)).toBe("short");
    expect(lessonLength(6)).toBe("medium");
    expect(lessonLength(10)).toBe("medium");
    expect(lessonLength(11)).toBe("long");
    expect(lessonLength(160)).toBe("long");
  });

  it("derives a status from the saved lesson record", () => {
    expect(lessonFilterStatus(undefined)).toBe("not-started");
    expect(lessonFilterStatus(IN_PROGRESS)).toBe("in-progress");
    expect(lessonFilterStatus(COMPLETED)).toBe("done");
    expect(lessonFilterStatus({ ...COMPLETED, skipped: true })).toBe("in-progress");
    expect(lessonFilterStatus({ ...COMPLETED, skippedSteps: [2] })).toBe("in-progress");
  });
});

describe("applying lesson filters", () => {
  it("keeps the full course untouched when no filter is set", () => {
    const before = JSON.stringify(SECTIONS);
    const result = filterCourseSections(SECTIONS, DEFAULT_LESSON_FILTERS);
    expect(result).toEqual(SECTIONS);
    expect(slugs(result)).toHaveLength(6);
    expect(countLessonsInSections(result)).toBe(6);
    expect(JSON.stringify(SECTIONS)).toBe(before);
  });

  it("keeps only the chosen section", () => {
    const result = filterCourseSections(
      SECTIONS,
      parseLessonFilters({ section: "getting-started" })
    );
    expect(result.map((section) => section.id)).toEqual(["getting-started"]);
    expect(slugs(result)).toEqual(["welcome", "installing-studio"]);
    expect(countLessonsInSections(result)).toBe(2);
  });

  it("filters by difficulty and drops sections with no match", () => {
    const beginner = filterCourseSections(
      SECTIONS,
      parseLessonFilters({ difficulty: "beginner" })
    );
    expect(beginner.map((section) => section.id)).toEqual(["getting-started", "data"]);
    expect(slugs(beginner)).toEqual(["welcome", "installing-studio", "leaderstats"]);

    const advanced = filterCourseSections(
      SECTIONS,
      parseLessonFilters({ difficulty: "advanced" })
    );
    expect(advanced.map((section) => section.id)).toEqual(["data"]);
    expect(slugs(advanced)).toEqual(["final-project"]);
  });

  it("filters by length bucket", () => {
    expect(
      slugs(filterCourseSections(SECTIONS, parseLessonFilters({ length: "short" })))
    ).toEqual(["welcome", "installing-studio", "leaderstats"]);
    expect(
      slugs(filterCourseSections(SECTIONS, parseLessonFilters({ length: "medium" })))
    ).toEqual(["save-loop", "data-security"]);
    expect(
      slugs(filterCourseSections(SECTIONS, parseLessonFilters({ length: "long" })))
    ).toEqual(["final-project"]);
  });

  it("filters by status using saved progress", () => {
    const progress = {
      welcome: COMPLETED,
      "installing-studio": IN_PROGRESS,
      leaderstats: IN_PROGRESS,
      "save-loop": { ...COMPLETED, skipped: true },
    };
    expect(
      slugs(filterCourseSections(SECTIONS, parseLessonFilters({ status: "done" }), progress))
    ).toEqual(["welcome"]);
    expect(
      slugs(
        filterCourseSections(SECTIONS, parseLessonFilters({ status: "in-progress" }), progress)
      )
    ).toEqual(["installing-studio", "leaderstats", "save-loop"]);
    expect(
      slugs(
        filterCourseSections(SECTIONS, parseLessonFilters({ status: "not-started" }), progress)
      )
    ).toEqual(["data-security", "final-project"]);
  });

  it("combines all four filters with AND", () => {
    const filters: LessonFilters = {
      section: "data",
      difficulty: "intermediate",
      length: "medium",
      status: "in-progress",
    };
    const progress = { "save-loop": IN_PROGRESS, "data-security": COMPLETED };
    const result = filterCourseSections(SECTIONS, filters, progress);
    expect(result.map((section) => section.id)).toEqual(["data"]);
    expect(slugs(result)).toEqual(["save-loop"]);
    expect(countLessonsInSections(result)).toBe(1);
  });

  it("returns no sections when nothing matches", () => {
    const result = filterCourseSections(
      SECTIONS,
      parseLessonFilters({ section: "getting-started", difficulty: "advanced" })
    );
    expect(result).toEqual([]);
    expect(countLessonsInSections(result)).toBe(0);
  });

  it("leaves the status filter out until browser progress is known", () => {
    const saved = parseLessonFilters({ section: "data", status: "done" });
    expect(filtersWithKnownProgress(saved, false)).toEqual({
      section: "data",
      difficulty: "",
      length: "",
      status: "",
    });
    expect(filtersWithKnownProgress(saved, true)).toEqual(saved);
    expect(
      slugs(filterCourseSections(SECTIONS, filtersWithKnownProgress(saved, false), {}))
    ).toEqual(["leaderstats", "save-loop", "data-security", "final-project"]);
  });

  it("matches one lesson directly", () => {
    const lesson = SECTIONS[1].lessons[1];
    expect(
      matchesLessonFilters(lesson, parseLessonFilters({ difficulty: "intermediate" }))
    ).toBe(true);
    expect(
      matchesLessonFilters(lesson, parseLessonFilters({ section: "getting-started" }))
    ).toBe(false);
    expect(
      matchesLessonFilters(lesson, parseLessonFilters({ status: "done" }), {
        "save-loop": COMPLETED,
      })
    ).toBe(true);
  });
});
