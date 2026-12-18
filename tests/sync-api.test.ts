import { beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeSnapshot } from "@/lib/sanitize-snapshot";

const prismaMock = vi.hoisted(() => ({
  progressProfile: { upsert: vi.fn().mockResolvedValue({}) },
  courseCompletion: {
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
  },
  sectionCompletion: {
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    findMany: vi.fn().mockResolvedValue([]),
    upsert: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
  },
  weeklyXp: {
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    findMany: vi.fn().mockResolvedValue([]),
    update: vi.fn().mockResolvedValue({}),
    create: vi.fn().mockResolvedValue({}),
  },
  user: { findUnique: vi.fn().mockResolvedValue(null) },
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/lessons", () => ({ getCourseStructure: () => [] }));

const { saveCloudState } = await import("@/lib/sync-api");

const emptySnapshot = sanitizeSnapshot({});
const userId = "user-1";
const emptyPayload = {
  progress: emptySnapshot,
  lastUpdated: null,
  completions: [],
};

describe("saveCloudState reset handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("removes course and section certificates when the reset flag is set", async () => {
    await saveCloudState(userId, { ...emptyPayload, reset: true });

    expect(prismaMock.courseCompletion.deleteMany).toHaveBeenCalledWith({
      where: { userId },
    });
    expect(prismaMock.sectionCompletion.deleteMany).toHaveBeenCalledWith({
      where: { userId },
    });
  });

  it("keeps certificates when an empty snapshot has no reset flag", async () => {
    await saveCloudState(userId, emptyPayload);

    expect(prismaMock.courseCompletion.deleteMany).not.toHaveBeenCalled();
    expect(prismaMock.sectionCompletion.deleteMany).not.toHaveBeenCalled();
  });
});

describe("saveCloudState spaced review state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stores the review schedule in the sanitized progress blob", async () => {
    const progress = sanitizeSnapshot({
      lessons: {
        scripts: {
          completedAt: "2026-12-01T12:00:00.000Z",
          reviewStage: 2,
          reviewDueAt: "2027-01-08T12:00:00.000Z",
          lastReviewedAt: "2026-12-09T12:00:00.000Z",
          lastVisitedAt: "2026-12-01T12:00:00.000Z",
          quizCorrect: 0,
          quizAttempted: 0,
          challengesSolved: 0,
          challengesAttempted: 0,
          activitiesSolved: 0,
          activitiesAttempted: 0,
          firstTrySolvedSteps: [],
          skippedSteps: [],
          skipped: false,
        },
      },
    });

    await saveCloudState(userId, {
      progress,
      lastUpdated: progress.lastUpdated,
      completions: [],
    });

    expect(prismaMock.progressProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          data: expect.objectContaining({
            lessons: expect.objectContaining({
              scripts: expect.objectContaining({
                reviewStage: 2,
                reviewDueAt: "2027-01-08T12:00:00.000Z",
                lastReviewedAt: "2026-12-09T12:00:00.000Z",
              }),
            }),
          }),
        }),
      })
    );
  });
});
