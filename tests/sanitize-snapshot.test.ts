import { describe, expect, it } from "vitest";
import type { LessonRecord } from "@/lib/progress-store";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";

function lesson(overrides: Record<string, unknown> = {}): LessonRecord {
  return {
    completedAt: null,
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
