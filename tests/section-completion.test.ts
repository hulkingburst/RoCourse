import { describe, expect, it } from "vitest";
import type { LessonRecord } from "@/lib/progress-store";
import { collectCompletedSections } from "@/lib/section-completion";

const sections = [{ id: "basics", title: "Basics", slugs: ["a", "b"] }];

function lesson(
  completedAt: string | null,
  skippedSteps: number[] = [],
  skipped = false
): LessonRecord {
  return {
    completedAt,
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
    skippedSteps,
    skipped,
  };
}

describe("collectCompletedSections", () => {
  it("does not complete a section on partial progress", () => {
    expect(
      collectCompletedSections(sections, {
        a: lesson("2026-12-01T10:00:00.000Z"),
      })
    ).toEqual([]);
  });

  it("does not count a lesson with a skipped step", () => {
    expect(
      collectCompletedSections(sections, {
        a: lesson("2026-12-01T10:00:00.000Z"),
        b: lesson("2026-12-02T10:00:00.000Z", [1]),
      })
    ).toEqual([]);
  });

  it("does not count a skipped lesson", () => {
    expect(
      collectCompletedSections(sections, {
        a: lesson("2026-12-01T10:00:00.000Z"),
        b: lesson("2026-12-02T10:00:00.000Z", [], true),
      })
    ).toEqual([]);
  });

  it("uses the latest lesson completion as the section date", () => {
    expect(
      collectCompletedSections(sections, {
        a: lesson("2026-12-01T10:00:00.000Z"),
        b: lesson("2026-12-03T10:00:00.000Z"),
      })
    ).toEqual([
      {
        sectionId: "basics",
        title: "Basics",
        completedAt: "2026-12-03T10:00:00.000Z",
      },
    ]);
  });
});
