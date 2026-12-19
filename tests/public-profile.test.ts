import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  sectionCompletionFindMany: vi.fn(),
  weeklyFirstCount: vi.fn(),
  feedbackResolvedCount: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
    sectionCompletion: { findMany: mocks.sectionCompletionFindMany },
  },
}));

vi.mock("@/lib/lessons", () => ({
  countLessons: () => 3,
  getAllLessonMetas: () => [{ slug: "a" }, { slug: "b" }, { slug: "new" }],
  getCourseStructure: () => [
    {
      id: "gameplay",
      title: "Game Systems",
      description: "",
      order: 4,
      lessons: [{ slug: "a" }, { slug: "b" }, { slug: "new" }],
    },
  ],
}));

vi.mock("@/lib/weekly-first", () => ({
  getWeeklyFirstCount: mocks.weeklyFirstCount,
}));

vi.mock("@/lib/feedback-resolved", () => ({
  getFeedbackResolvedCount: mocks.feedbackResolvedCount,
}));

import { getPublicProfile } from "@/lib/users";

function user(progressData: unknown) {
  return {
    id: "u1",
    handle: "old-learner",
    publicProfile: true,
    name: "Old Learner",
    avatar: null,
    title: null,
    status: null,
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    progress: progressData ? { data: progressData } : null,
    completions: [],
    _count: { followers: 0, following: 0 },
  };
}

beforeEach(() => {
  mocks.userFindUnique.mockReset();
  mocks.sectionCompletionFindMany.mockReset();
  mocks.weeklyFirstCount.mockResolvedValue(0);
  mocks.feedbackResolvedCount.mockResolvedValue(0);
});

describe("getPublicProfile section certificates", () => {
  it("shows a stored section certificate the live progress no longer derives", async () => {
    const completedAt = new Date("2026-11-20T10:00:00.000Z");
    mocks.userFindUnique.mockResolvedValue(
      user({
        lessons: {
          a: { completedAt: "2026-11-01T10:00:00.000Z" },
          b: { completedAt: "2026-11-02T10:00:00.000Z" },
        },
      })
    );
    mocks.sectionCompletionFindMany.mockResolvedValue([
      { sectionId: "gameplay", completedAt },
    ]);

    const profile = await getPublicProfile("old-learner");

    expect(profile?.sectionCertificates).toEqual([
      { sectionId: "gameplay", title: "Game Systems", completedAt },
    ]);
  });

  it("keeps deriving a section certificate when no row exists yet", async () => {
    mocks.userFindUnique.mockResolvedValue(
      user({
        lessons: {
          a: { completedAt: "2026-11-01T10:00:00.000Z" },
          b: { completedAt: "2026-11-02T10:00:00.000Z" },
          new: { completedAt: "2026-11-03T10:00:00.000Z" },
        },
      })
    );
    mocks.sectionCompletionFindMany.mockResolvedValue([]);

    const profile = await getPublicProfile("old-learner");

    expect(profile?.sectionCertificates).toEqual([
      {
        sectionId: "gameplay",
        title: "Game Systems",
        completedAt: new Date("2026-11-03T10:00:00.000Z"),
      },
    ]);
  });
});
