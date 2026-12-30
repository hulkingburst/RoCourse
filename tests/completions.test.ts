import { describe, expect, it } from "vitest";
import type { LessonRecord } from "@/lib/progress-store";
import { getCompletions } from "@/lib/completions";
import type { ProgressSnapshot } from "@/lib/sync-types";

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

function snapshot(capstone: LessonRecord): ProgressSnapshot {
  return {
    lessons: { "final-project": capstone },
    bookmarks: [],
    recentlyViewed: [],
    lastLesson: null,
    finishedPath: "tycoon",
    quickQuizzesCompleted: 0,
    dailyChallengesCompleted: 0,
    drillsPlayed: 0,
    drillHighScore: 0,
    lastDailyChallengeDate: null,
    activityDays: {},
    streak: 0,
    longestStreak: 0,
    lastStreakDate: null,
    xp: 0,
    weeklyXp: {},
    missedSteps: {},
    notes: {},
    lastUpdated: null,
  };
}

describe("getCompletions", () => {
  it("uses the capstone lesson's completion date", () => {
    const completedAt = "2026-12-01T10:00:00.000Z";

    const [completion] = getCompletions(snapshot(lesson(completedAt)));

    expect(completion).toMatchObject({
      courseId: "rocourse-coin-tycoon",
      completedAt,
    });
  });

  it("does not complete the course when the capstone has a skipped step", () => {
    expect(
      getCompletions(snapshot(lesson("2026-12-01T10:00:00.000Z", [2])))
    ).toEqual([]);
  });

  it("does not complete the course when the capstone lesson was skipped", () => {
    expect(
      getCompletions(snapshot(lesson("2026-12-01T10:00:00.000Z", [], true)))
    ).toEqual([]);
  });
});
