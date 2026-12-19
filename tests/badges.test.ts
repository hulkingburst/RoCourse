import { describe, expect, it } from "vitest";
import { BADGES, extractBadgeStats } from "@/lib/badges";
import { getAllLessonMetas } from "@/lib/lessons";

const knownSlugs = new Set(getAllLessonMetas().map((meta) => meta.slug));
const realSlug = getAllLessonMetas()[0].slug;

describe("extractBadgeStats", () => {
  it("ignores lesson slugs that are not in the course", () => {
    const stats = extractBadgeStats(
      {
        lessons: {
          "fake-one": {
            completedAt: "2026-12-01T10:00:00.000Z",
            firstTrySolvedSteps: [0, 1],
            challengesSolved: 4,
          },
          "fake-two": {
            completedAt: "2026-12-02T10:00:00.000Z",
            firstTrySolvedSteps: [0],
            challengesSolved: 3,
          },
        },
      },
      2,
      knownSlugs
    );

    expect(stats.lessonsCompleted).toBe(0);
    expect(stats.medals).toBe(0);
    expect(stats.challengesSolved).toBe(0);
    const courseComplete = BADGES.find((badge) => badge.id === "course-complete");
    expect(courseComplete?.earned(stats)).toBe(false);
  });

  it("still counts real course slugs", () => {
    const stats = extractBadgeStats(
      {
        lessons: {
          [realSlug]: {
            completedAt: "2026-12-01T10:00:00.000Z",
            firstTrySolvedSteps: [0],
            challengesSolved: 2,
          },
          "fake-one": {
            completedAt: "2026-12-02T10:00:00.000Z",
            firstTrySolvedSteps: [0, 1],
            challengesSolved: 5,
          },
        },
      },
      1,
      knownSlugs
    );

    expect(stats.lessonsCompleted).toBe(1);
    expect(stats.medals).toBe(1);
    expect(stats.challengesSolved).toBe(2);
  });
});
