// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isLessonComplete, isLessonLocked, useProgressStore } from "@/lib/progress-store";
import { dayKey } from "@/lib/streak";
import { weekKey, XP_ACTIVITY_FIRST_TRY, XP_LESSON, XP_QUIZ_CORRECT } from "@/lib/xp";

const store = () => useProgressStore.getState();

beforeEach(() => {
  localStorage.clear();
  store().resetProgress();
});

describe("lesson completion", () => {
  it("awards lesson XP only on the first completion", () => {
    store().markLessonComplete("scripts");
    expect(store().xp).toBe(XP_LESSON);
    expect(store().lessons.scripts.completedAt).not.toBeNull();
    expect(store().streak).toBe(1);

    store().markLessonComplete("scripts");
    expect(store().xp).toBe(XP_LESSON);
  });

  it("removes the lesson XP when completion is toggled off", () => {
    store().markLessonComplete("scripts");
    store().toggleLessonComplete("scripts");

    expect(store().lessons.scripts.completedAt).toBeNull();
    expect(store().xp).toBe(0);
    expect(store().weeklyXp[weekKey(new Date())]).toBe(0);
  });
});

describe("quiz and activity results", () => {
  it("awards XP for correct quiz answers only", () => {
    store().recordQuizResult("scripts", true);
    store().recordQuizResult("scripts", false);

    expect(store().xp).toBe(XP_QUIZ_CORRECT);
    expect(store().lessons.scripts.quizCorrect).toBe(1);
    expect(store().lessons.scripts.quizAttempted).toBe(2);
  });

  it("awards the first-try bonus once per activity step", () => {
    store().recordActivityResult("scripts", true, "1");
    store().recordActivityResult("scripts", true, "1");
    store().recordActivityResult("scripts", true, null);

    expect(store().xp).toBe(XP_ACTIVITY_FIRST_TRY);
    expect(store().lessons.scripts.activitiesSolved).toBe(3);
    expect(store().lessons.scripts.firstTrySolvedSteps).toEqual(["1"]);
  });
});

describe("skipped steps", () => {
  it("records a skip without marking the step or lesson solved", () => {
    store().skipStep("scripts", 1);

    expect(store().lessons.scripts.skippedSteps).toEqual([1]);
    expect(store().lessons.scripts.completedAt).toBeNull();
    expect(store().xp).toBe(0);
  });

  it("clears a skip when the step is answered, then allows completion", () => {
    store().skipStep("scripts", 1);
    store().clearSkippedStep("scripts", 1);

    expect(store().lessons.scripts.skippedSteps).toEqual([]);
    store().markLessonComplete("scripts");
    expect(store().lessons.scripts.completedAt).not.toBeNull();
  });

  it("does not complete a lesson while a skipped step remains", () => {
    store().skipStep("scripts", 0);
    store().skipStep("scripts", 2);
    store().markLessonComplete("scripts");

    expect(store().lessons.scripts.completedAt).toBeNull();
    expect(store().xp).toBe(0);
  });
});

describe("skipped lessons", () => {
  it("records a lesson skip without completing it or earning XP", () => {
    store().skipLesson("scripts");

    expect(store().lessons.scripts.skipped).toBe(true);
    expect(store().lessons.scripts.completedAt).toBeNull();
    expect(isLessonComplete(store().lessons, "scripts")).toBe(false);
    expect(store().xp).toBe(0);
    expect(store().streak).toBe(0);
  });

  it("counts the lesson normally once every step is answered", () => {
    store().skipLesson("scripts");
    store().markLessonComplete("scripts");

    expect(store().lessons.scripts.skipped).toBe(false);
    expect(isLessonComplete(store().lessons, "scripts")).toBe(true);
    expect(store().xp).toBe(XP_LESSON);
  });

  it("opens the next lesson without making the skipped one complete", () => {
    const order = [{ slug: "scripts" }, { slug: "loops" }];

    expect(isLessonLocked(store().lessons, order, 1)).toBe(true);
    store().skipLesson("scripts");
    expect(isLessonLocked(store().lessons, order, 1)).toBe(false);
    expect(isLessonComplete(store().lessons, "scripts")).toBe(false);
  });

  it("never removes an earned completion", () => {
    store().markLessonComplete("scripts");
    store().skipLesson("scripts");

    expect(isLessonComplete(store().lessons, "scripts")).toBe(true);
    expect(store().xp).toBe(XP_LESSON);
  });
});

describe("review ledger", () => {
  it("tracks missed steps and clears them when solved", () => {
    store().updateMissedStep("scripts", 2, false);
    store().updateMissedStep("scripts", 1, false);
    store().updateMissedStep("scripts", 1, false);
    expect(store().missedSteps.scripts).toEqual([1, 2]);

    store().updateMissedStep("scripts", 1, true);
    expect(store().missedSteps.scripts).toEqual([2]);

    store().updateMissedStep("scripts", 2, true);
    expect(store().missedSteps.scripts).toBeUndefined();
  });
});

describe("spaced review schedule", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("schedules the first review one day after completion", () => {
    store().markLessonComplete("scripts");

    expect(store().lessons.scripts.reviewStage).toBe(0);
    expect(store().lessons.scripts.reviewDueAt).toBe(
      "2026-12-02T12:00:00.000Z"
    );
    expect(store().lessons.scripts.lastReviewedAt).toBeNull();
  });

  it("advances through 1, 7 and 30 day reviews without changing XP or streak", () => {
    store().markLessonComplete("scripts");
    const xp = store().xp;
    const streak = store().streak;
    const completedAt = store().lessons.scripts.completedAt;

    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    store().markLessonReviewed("scripts");
    expect(store().lessons.scripts.reviewStage).toBe(1);
    expect(store().lessons.scripts.reviewDueAt).toBe(
      "2026-12-09T12:00:00.000Z"
    );
    expect(store().lessons.scripts.lastReviewedAt).toBe(
      "2026-12-02T12:00:00.000Z"
    );
    expect(store().xp).toBe(xp);
    expect(store().streak).toBe(streak);
    expect(store().lessons.scripts.completedAt).toBe(completedAt);

    vi.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
    store().markLessonReviewed("scripts");
    expect(store().lessons.scripts.reviewStage).toBe(2);
    expect(store().lessons.scripts.reviewDueAt).toBe(
      "2027-01-08T12:00:00.000Z"
    );

    vi.setSystemTime(new Date("2027-01-08T12:00:00.000Z"));
    store().markLessonReviewed("scripts");
    expect(store().lessons.scripts.reviewStage).toBe(3);
    expect(store().lessons.scripts.reviewDueAt).toBeNull();

    store().markLessonReviewed("scripts");
    expect(store().lessons.scripts.reviewStage).toBe(3);
    expect(store().lessons.scripts.lastReviewedAt).toBe(
      "2027-01-08T12:00:00.000Z"
    );
  });

  it("does not schedule or advance reviews for incomplete or skipped lessons", () => {
    store().markLessonReviewed("scripts");
    expect(store().lessons.scripts).toBeUndefined();

    store().skipLesson("scripts");
    store().markLessonReviewed("scripts");
    expect(store().lessons.scripts.reviewStage).toBe(0);
    expect(store().lessons.scripts.reviewDueAt).toBeNull();

    store().skipStep("loops", 0);
    store().markLessonReviewed("loops");
    expect(store().lessons.loops.reviewDueAt).toBeNull();
  });

  it("clears a review schedule when completion is toggled off and restarts it on", () => {
    store().markLessonComplete("scripts");
    vi.setSystemTime(new Date("2026-12-02T12:00:00.000Z"));
    store().markLessonReviewed("scripts");

    store().toggleLessonComplete("scripts");
    expect(store().lessons.scripts.completedAt).toBeNull();
    expect(store().lessons.scripts.reviewStage).toBe(0);
    expect(store().lessons.scripts.reviewDueAt).toBeNull();
    expect(store().lessons.scripts.lastReviewedAt).toBeNull();

    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));
    store().toggleLessonComplete("scripts");
    expect(store().lessons.scripts.reviewStage).toBe(0);
    expect(store().lessons.scripts.reviewDueAt).toBe(
      "2026-12-11T12:00:00.000Z"
    );
  });
});

describe("other progress", () => {
  it("keeps only the 20 most recent views", () => {
    for (let i = 0; i < 25; i++) store().recordView(`lesson-${i}`);

    expect(store().recentlyViewed).toHaveLength(20);
    expect(store().recentlyViewed[0]).toBe("lesson-24");
    expect(store().lastLesson).toBe("lesson-24");
  });

  it("counts a daily challenge once per day", () => {
    store().recordDailyChallengeCompleted();
    store().recordDailyChallengeCompleted();

    expect(store().dailyChallengesCompleted).toBe(1);
    expect(store().lastDailyChallengeDate).toBe(dayKey(new Date()));
  });
});
