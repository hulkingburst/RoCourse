import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  courseCompletionFindUnique: vi.fn(),
  sectionCompletionFindUnique: vi.fn(),
  sectionCompletionFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
    courseCompletion: { findUnique: mocks.courseCompletionFindUnique },
    sectionCompletion: {
      findUnique: mocks.sectionCompletionFindUnique,
      findMany: mocks.sectionCompletionFindMany,
    },
  },
}));

vi.mock("@/lib/lessons", () => ({
  getCourseStructure: () => [
    {
      id: "basics",
      title: "Basics",
      description: "",
      order: 0,
      lessons: [{ slug: "a" }],
    },
  ],
}));

import {
  getShareableCertificate,
  unionSectionCompletions,
} from "@/lib/certificates";

describe("unionSectionCompletions", () => {
  it("keeps a stored certificate after the live section gains a lesson", () => {
    const completedAt = new Date("2026-12-09T12:00:00.000Z");
    expect(
      unionSectionCompletions(
        [
          {
            id: "data",
            title: "Player Data & Security",
            slugs: ["a", "b", "new"],
          },
        ],
        [],
        [{ sectionId: "data", completedAt }]
      )
    ).toEqual([
      {
        sectionId: "data",
        title: "Player Data & Security",
        completedAt: completedAt.toISOString(),
      },
    ]);
  });

  it("adds a section derived from saved progress", () => {
    expect(
      unionSectionCompletions(
        [{ id: "basics", title: "Basics", slugs: ["a", "b"] }],
        [
          {
            sectionId: "basics",
            title: "Basics",
            completedAt: "2026-12-09T12:00:00.000Z",
          },
        ],
        []
      )
    ).toEqual([
      {
        sectionId: "basics",
        title: "Basics",
        completedAt: "2026-12-09T12:00:00.000Z",
      },
    ]);
  });
});

describe("getShareableCertificate dates", () => {
  const now = new Date("2026-12-18T12:00:00.000Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    mocks.userFindUnique.mockReset();
    mocks.courseCompletionFindUnique.mockReset();
    mocks.sectionCompletionFindUnique.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("clamps a future course completion date to now", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "u1",
      publicProfile: true,
      name: "Vik",
      progress: {
        data: {
          lessons: {
            "final-project": { completedAt: "2099-01-01T00:00:00.000Z" },
          },
          finishedPath: "tycoon",
        },
      },
    });
    mocks.courseCompletionFindUnique.mockResolvedValue({
      title: "Main Roblox Development Course — Coin Tycoon Path",
      completedAt: new Date("2026-12-01T00:00:00.000Z"),
    });

    const certificate = await getShareableCertificate(
      "vik",
      "course-rocourse-coin-tycoon"
    );

    expect(certificate?.completedAt).toBe(now.toISOString());
  });

  it("clamps a future derived section date to now", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "u1",
      publicProfile: true,
      name: "Vik",
      progress: {
        data: {
          lessons: { a: { completedAt: "2099-02-02T00:00:00.000Z" } },
        },
      },
    });
    mocks.sectionCompletionFindUnique.mockResolvedValue(null);

    const certificate = await getShareableCertificate("vik", "section-basics");

    expect(certificate?.completedAt).toBe(now.toISOString());
  });

  it("keeps a past derived section date unchanged", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "u1",
      publicProfile: true,
      name: "Vik",
      progress: {
        data: {
          lessons: { a: { completedAt: "2026-12-03T10:00:00.000Z" } },
        },
      },
    });
    mocks.sectionCompletionFindUnique.mockResolvedValue(null);

    const certificate = await getShareableCertificate("vik", "section-basics");

    expect(certificate?.completedAt).toBe("2026-12-03T10:00:00.000Z");
  });
});
