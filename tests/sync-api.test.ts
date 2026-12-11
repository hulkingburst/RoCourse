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
