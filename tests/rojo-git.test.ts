import { describe, expect, it } from "vitest";
import { isAnswerCorrect, joinGapAnswers } from "@/components/activities/grading";
import { parseProgressImport } from "@/lib/export";
import { readLesson, readLessonMetas } from "@/lib/lesson-content";
import { splitLessonSource } from "@/lib/steps";

const LESSON_SLUG = "rojo-git";

describe("rojo-git lesson", () => {
  it("sits directly before next-steps in leveling-up with backward prerequisites", () => {
    const metas = readLessonMetas();
    const testing = metas.find((meta) => meta.slug === "testing-fundamentals");
    const lesson = metas.find((meta) => meta.slug === LESSON_SLUG);
    const nextSteps = metas.find((meta) => meta.slug === "next-steps");
    expect(testing, "testing-fundamentals should exist").toBeDefined();
    expect(lesson, "rojo-git should exist").toBeDefined();
    expect(nextSteps, "next-steps should exist").toBeDefined();
    expect(lesson!.sectionId).toBe("leveling-up");
    expect(lesson!.order).toBe(testing!.order + 1);
    expect(nextSteps!.order).toBe(lesson!.order + 1);
    expect(lesson!.prerequisites).toEqual(
      expect.arrayContaining(["testing-fundamentals", "modules"])
    );

    const section = metas
      .filter((meta) => meta.sectionId === "leveling-up")
      .sort((a, b) => a.order - b.order);
    const testingIndex = section.findIndex(
      (meta) => meta.slug === "testing-fundamentals"
    );
    expect(section[testingIndex + 1]?.slug).toBe(LESSON_SLUG);
    expect(section[testingIndex + 2]?.slug).toBe("next-steps");
    expect(new Set(section.map((meta) => meta.order)).size).toBe(section.length);

    for (const slug of lesson!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < lesson!.sectionOrder ||
        (earlier!.sectionOrder === lesson!.sectionOrder &&
          earlier!.order < lesson!.order);
      expect(backward, `${slug} should be taught before rojo-git`).toBe(true);
    }
  });

  it("has seven steps and six graded activities", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const steps = splitLessonSource(lesson!.content);
    expect(lesson!.content.match(/<Step>/g)).toHaveLength(7);
    expect(steps.filter((step) => step.hasActivity)).toHaveLength(6);
    expect(lesson!.meta.activityCount).toBe(6);
    expect(lesson!.meta.activitySteps).toHaveLength(6);

    const activityStep = steps.find((step) =>
      step.source.includes("<ArrangeCode")
    );
    expect(activityStep, "lesson should have an ArrangeCode step").toBeDefined();
    expect(activityStep!.hasActivity).toBe(true);
    const arrangeIndex = steps.indexOf(activityStep!);
    expect(lesson!.meta.activitySteps).toContain(arrangeIndex);
  });

  it("covers the Rojo and Git workflow basics without dates", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const content = lesson!.content;
    for (const required of [
      "default.project.json",
      "rojo serve",
      ".gitignore",
      "Connect",
      "pull request",
      "ServerScriptService",
      "ReplicatedStorage",
      "StarterPlayerScripts",
      "*.rbxlx",
    ]) {
      expect(content, `lesson should mention ${required}`).toContain(required);
    }
    expect(content).not.toMatch(/\b20\d\d\b/);
  });
});

describe("Rojo + Git activity grading", () => {
  it("accepts the src/server path and rejects another folder", () => {
    expect(isAnswerCorrect("src/server", "src/server")).toBe(true);
    expect(isAnswerCorrect("  SRC / SERVER ", "src/server")).toBe(true);
    expect(isAnswerCorrect("src/client", "src/server")).toBe(false);
  });

  it("accepts rojo serve and rejects other commands", () => {
    const answer = [["rojo serve"], ["rojo serve default.project.json"]];
    expect(isAnswerCorrect("rojo serve", answer)).toBe(true);
    expect(isAnswerCorrect("ROJO   SERVE", answer)).toBe(true);
    expect(isAnswerCorrect("rojo serve default.project.json", answer)).toBe(true);
    expect(isAnswerCorrect("rojo build", answer)).toBe(false);
    expect(isAnswerCorrect("serve rojo", answer)).toBe(false);
  });

  it("accepts src and .gitignore in the two-gap fill blank", () => {
    const answer = "src / .gitignore";
    expect(isAnswerCorrect(joinGapAnswers(["src", ".gitignore"]), answer)).toBe(
      true
    );
    expect(isAnswerCorrect("src / .gitignore", answer)).toBe(true);
    expect(
      isAnswerCorrect(joinGapAnswers([".gitignore", "src"]), answer)
    ).toBe(false);
    expect(
      isAnswerCorrect(joinGapAnswers(["src", "default.project.json"]), answer)
    ).toBe(false);
  });

  it("keeps the branch, add, commit, push, pull request order", () => {
    const lesson = readLesson(LESSON_SLUG);
    expect(lesson).not.toBeNull();
    const content = lesson!.content;
    const lines = [
      "git switch -c fix-coin-save",
      "# make the fix and test it in Studio",
      "git add src/server/SaveLoop.server.luau",
      'git commit -m "Save coins when a player leaves"',
      "git push -u origin fix-coin-save",
      "# open a pull request on GitHub",
    ];
    let cursor = -1;
    for (const line of lines) {
      const index = content.indexOf(line, cursor + 1);
      expect(index, `lesson should contain ${line}`).toBeGreaterThan(cursor);
      cursor = index;
    }
    expect(content).toContain("git push --force origin main");
    expect(content).toContain("git add *.rbxlx");
  });
});

describe("rojo-git progress export", () => {
  it("keeps a completed rojo-git record through export and import", () => {
    const record = {
      completedAt: "2026-12-18T00:00:00.000Z",
      reviewStage: 0,
      reviewDueAt: "2026-12-19T00:00:00.000Z",
      lastReviewedAt: null,
      lastVisitedAt: "2026-12-18T00:00:00.000Z",
      quizCorrect: 4,
      quizAttempted: 4,
      challengesSolved: 0,
      challengesAttempted: 0,
      activitiesSolved: 6,
      activitiesAttempted: 6,
      firstTrySolvedSteps: ["1", "2", "3", "4", "5", "6"],
      skippedSteps: [],
      skipped: false,
    };
    const exported = JSON.stringify({
      schemaVersion: 1,
      exportedAt: "2026-12-18T00:00:05.000Z",
      progress: { lessons: { [LESSON_SLUG]: record } },
      completions: [],
    });

    const parsed = parseProgressImport(exported);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.progress.lessons[LESSON_SLUG]).toEqual(record);
  });
});
