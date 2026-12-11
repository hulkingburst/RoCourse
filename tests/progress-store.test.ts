// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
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
