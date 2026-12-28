import { describe, expect, it } from "vitest";
import { CONTENT_SNAPSHOT } from "@/lib/content-snapshot";
import { readLesson, readSearchEntries } from "@/lib/lesson-content";
import { extractProseSentences } from "@/lib/lesson-prose";
import { searchLessons } from "@/lib/search";
import type { SearchEntry } from "@/lib/types";

function entry(partial: Partial<SearchEntry> & { slug: string }): SearchEntry {
  return {
    title: partial.slug,
    description: "",
    sectionId: "luau-basics",
    sectionTitle: "Luau Basics",
    difficulty: "beginner",
    estimatedMinutes: 5,
    tags: [],
    keywords: [],
    headings: [],
    body: [],
    ...partial,
  };
}

describe("lesson prose extraction", () => {
  it("keeps prose and inline code but drops headings, code fences and component props", () => {
    const mdx = [
      "## Heading only",
      "",
      "Every living game has a `heartbeat`: it runs `task.wait(1)` between beats. A second sentence follows.",
      "",
      "```luau",
      'local fenceOnly = "never indexed"',
      "```",
      "",
      "<Note>",
      "The note text mentions `player.leaderstats`.",
      "</Note>",
      "",
      "<Mcq",
      '  question="Prop question text"',
      '  explanation="Only when the value > 0 works"',
      "  answer={1}",
      "/>",
    ].join("\n");

    const sentences = extractProseSentences(mdx);
    const joined = sentences.join(" ");

    expect(sentences).toContain(
      "Every living game has a heartbeat: it runs task.wait(1) between beats."
    );
    expect(sentences).toContain("A second sentence follows.");
    expect(sentences).toContain("The note text mentions player.leaderstats.");
    expect(joined).not.toContain("Heading only");
    expect(joined).not.toContain("fenceOnly");
    expect(joined).not.toContain("Prop question text");
    expect(joined).not.toContain("Only when the value");
    expect(joined).not.toContain("0 works");
  });

  it("keeps punctuation inside inline code from splitting a sentence", () => {
    expect(
      extractProseSentences('Call `task.wait(1)`. Then `print("Go!")` runs. Done!')
    ).toEqual(['Call task.wait(1).', 'Then print("Go!") runs.', "Done!"]);
  });

  it("keeps a bold numbered paragraph whole without a number fragment", () => {
    expect(
      extractProseSentences(
        "**2. Allocation churn.** Building a table every frame makes the garbage collector run."
      )
    ).toEqual([
      "Allocation churn.",
      "Building a table every frame makes the garbage collector run.",
    ]);
  });
});

describe("content snapshot search index", () => {
  it("stores prose sentences for every lesson, including inline code", () => {
    for (const meta of CONTENT_SNAPSHOT.metas) {
      const sentences = CONTENT_SNAPSHOT.bodies[meta.slug];
      expect(Array.isArray(sentences), meta.slug).toBe(true);
      expect(sentences.length, meta.slug).toBeGreaterThan(0);
    }

    const loops = CONTENT_SNAPSHOT.bodies.loops;
    expect(loops).toContain(
      "Every living game has a heartbeat: something that runs constantly, checking and updating."
    );
    expect(loops.some((sentence) => sentence.includes("while true do"))).toBe(true);
    expect(loops.join(" ")).not.toContain("local count = 5");
  });

  it("matches the committed snapshot for the loops lesson", () => {
    const lesson = readLesson("loops");
    expect(lesson).not.toBeNull();
    expect(CONTENT_SNAPSHOT.bodies.loops).toEqual(
      extractProseSentences(lesson!.content)
    );
  });
});

describe("searchLessons", () => {
  it("finds a term in lesson prose and returns the matching sentence split for highlight", () => {
    const results = searchLessons(readSearchEntries(), "breathing");
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].entry.slug).toBe("loops");
    expect(results[0].excerpt).toEqual({
      before: "Think of while true as ",
      match: "breathing",
      after: ": the wait is the breath.",
    });
  });

  it("finds inline code inside prose and keeps the token in the sentence", () => {
    const entries = [
      entry({
        slug: "wait",
        title: "Pausing code",
        body: ["Call task.wait(1) to pause the loop."],
      }),
      entry({
        slug: "unrelated",
        title: "Unrelated lesson",
        body: ["Nothing to see here."],
      }),
    ];
    const results = searchLessons(entries, "task.wait(1)");
    expect(results.map((result) => result.entry.slug)).toEqual(["wait"]);
    expect(results[0].excerpt).toEqual({
      before: "Call ",
      match: "task.wait(1)",
      after: " to pause the loop.",
    });
  });

  it("keeps the lesson's casing in the highlighted match", () => {
    const entries = [
      entry({
        slug: "signal",
        title: "Frame signals",
        body: ["The Heartbeat signal fires once per frame."],
      }),
    ];
    const [hit] = searchLessons(entries, "heartbeat");
    expect(hit.excerpt).toEqual({
      before: "The ",
      match: "Heartbeat",
      after: " signal fires once per frame.",
    });
  });

  it("ranks title matches first, then heading, then prose, then other metadata", () => {
    const entries = [
      entry({
        slug: "meta",
        title: "Save basics",
        description: "Learn about widgets in this lesson.",
      }),
      entry({
        slug: "prose",
        title: "Loops in practice",
        body: ["A place where the term widget appears in prose."],
      }),
      entry({
        slug: "heading",
        title: "Another lesson",
        headings: ["Using the widget well"],
      }),
      entry({ slug: "title", title: "Widget basics" }),
    ];

    expect(searchLessons(entries, "widget").map((result) => result.entry.slug)).toEqual([
      "title",
      "heading",
      "prose",
      "meta",
    ]);
  });

  it("keeps the highlighted sentence on title matches and leaves other rows clean", () => {
    const entries = [
      entry({ slug: "loops", title: "Loops", body: ["Loops repeat work."] }),
      entry({
        slug: "other",
        title: "Something else",
        description: "No match in the body.",
      }),
    ];

    const [titleHit] = searchLessons(entries, "loops");
    expect(titleHit.entry.slug).toBe("loops");
    expect(titleHit.excerpt).toEqual({
      before: "",
      match: "Loops",
      after: " repeat work.",
    });

    const otherHit = searchLessons(entries, "something").find(
      (result) => result.entry.slug === "other"
    );
    expect(otherHit).toBeDefined();
    expect(otherHit!.excerpt).toBeNull();
  });

  it("returns no results for a blank query", () => {
    expect(searchLessons(readSearchEntries(), "   ")).toEqual([]);
  });
});
