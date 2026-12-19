import { describe, expect, it } from "vitest";
import { knownMissedEntries } from "@/lib/review-entries";

describe("knownMissedEntries", () => {
  it("skips slugs that are not in lessonTitles", () => {
    const entries = knownMissedEntries(
      { scripts: [1, 2], "removed-lesson": [0], empty: [] },
      { scripts: "Scripts" }
    );
    expect(entries).toEqual([{ slug: "scripts", title: "Scripts", count: 2 }]);
  });

  it("keeps only real lessons and sorts by count", () => {
    const entries = knownMissedEntries(
      { a: [0], fake: [0, 1, 2], b: [0, 1, 2, 3] },
      { a: "A", b: "B" }
    );
    expect(entries.map((entry) => entry.slug)).toEqual(["b", "a"]);
  });
});
