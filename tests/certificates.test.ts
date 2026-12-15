import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/lessons", () => ({ getCourseStructure: () => [] }));

import { unionSectionCompletions } from "@/lib/certificates";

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
