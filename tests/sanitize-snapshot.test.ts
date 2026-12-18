import { describe, expect, it } from "vitest";
import type { LessonRecord } from "@/lib/progress-store";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";

function lesson(overrides: Record<string, unknown> = {}): LessonRecord {
  return {
    completedAt: null,
    reviewStage: 0,
    reviewDueAt: null,
    lastReviewedAt: null,
    lastVisitedAt: "2026-12-11T00:00:00.000Z",
    quizCorrect: 0,
    quizAttempted: 0,
    challengesSolved: 0,
    challengesAttempted: 0,
    activitiesSolved: 0,
    activitiesAttempted: 0,
    firstTrySolvedSteps: [],
    skippedSteps: [],
    skipped: false,
    ...overrides,
  } as LessonRecord;
}

describe("sanitizeSnapshot skipped steps", () => {
  it("keeps valid skipped step indices and drops junk", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        scripts: lesson({ skippedSteps: [2, 0, 2, -1, 1.5, "3"] }),
      },
    });

    expect(clean.lessons.scripts.skippedSteps).toEqual([0, 2]);
  });

  it("defaults old records to an empty list", () => {
    const clean = sanitizeSnapshot({
      lessons: { scripts: lesson({ skippedSteps: undefined }) },
    });

    expect(clean.lessons.scripts.skippedSteps).toEqual([]);
  });
});

describe("sanitizeSnapshot completion dates", () => {
  it("drops a date the profile pages cannot format", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        scripts: lesson({ completedAt: "not a date" }),
        loops: lesson({ completedAt: "2026-13-45T99:00:00.000Z" }),
      },
    });

    expect(clean.lessons.scripts.completedAt).toBeNull();
    expect(clean.lessons.loops.completedAt).toBeNull();
  });

  it("keeps a valid date unchanged", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        scripts: lesson({ completedAt: "2026-12-11T08:30:00.000Z" }),
      },
    });

    expect(clean.lessons.scripts.completedAt).toBe("2026-12-11T08:30:00.000Z");
  });
});

describe("sanitizeSnapshot skipped lessons", () => {
  it("keeps a real skip flag and defaults missing or junk values", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        scripts: lesson({ skipped: true }),
        loops: lesson({ skipped: "yes" }),
        old: lesson({ skipped: undefined }),
      },
    });

    expect(clean.lessons.scripts.skipped).toBe(true);
    expect(clean.lessons.loops.skipped).toBe(false);
    expect(clean.lessons.old.skipped).toBe(false);
  });
});

describe("sanitizeSnapshot spaced review schedule", () => {
  it("keeps valid review progress and initializes old completed records", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        scripts: lesson({
          completedAt: "2026-12-01T12:00:00.000Z",
          reviewStage: 2,
          reviewDueAt: "2027-01-08T12:00:00.000Z",
          lastReviewedAt: "2026-12-09T12:00:00.000Z",
        }),
        loops: lesson({ completedAt: "2026-12-01T12:00:00.000Z" }),
      },
    });

    expect(clean.lessons.scripts).toMatchObject({
      reviewStage: 2,
      reviewDueAt: "2027-01-08T12:00:00.000Z",
      lastReviewedAt: "2026-12-09T12:00:00.000Z",
    });
    expect(clean.lessons.loops).toMatchObject({
      reviewStage: 0,
      reviewDueAt: "2026-12-02T12:00:00.000Z",
      lastReviewedAt: null,
    });
  });

  it("derives a missing due date from the last review for an advanced stage", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        tables: lesson({
          completedAt: "2026-12-01T12:00:00.000Z",
          reviewStage: 1,
          reviewDueAt: "not a date",
          lastReviewedAt: "2026-12-02T12:00:00.000Z",
        }),
      },
    });

    expect(clean.lessons.tables).toMatchObject({
      reviewStage: 1,
      reviewDueAt: "2026-12-09T12:00:00.000Z",
      lastReviewedAt: "2026-12-02T12:00:00.000Z",
    });
  });

  it("clears junk review state and clamps out-of-range stages", () => {
    const clean = sanitizeSnapshot({
      lessons: {
        scripts: lesson({
          reviewStage: 2,
          reviewDueAt: "2026-12-09T12:00:00.000Z",
          lastReviewedAt: "2026-12-02T12:00:00.000Z",
        }),
        loops: lesson({
          completedAt: "2026-12-01T12:00:00.000Z",
          reviewStage: 99,
          reviewDueAt: "junk",
          lastReviewedAt: 42,
        }),
      },
    });

    expect(clean.lessons.scripts).toMatchObject({
      reviewStage: 0,
      reviewDueAt: null,
      lastReviewedAt: null,
    });
    expect(clean.lessons.loops).toMatchObject({
      reviewStage: 3,
      reviewDueAt: null,
      lastReviewedAt: null,
    });
  });
});
