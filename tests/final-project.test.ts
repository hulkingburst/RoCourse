import { describe, expect, it } from "vitest";
import { isAnswerCorrect } from "@/components/activities/grading";
import { readLesson, readLessonMetas } from "@/lib/lesson-content";
import { detectGradedActivity, splitLessonSource } from "@/lib/steps";

const LESSON_SLUG = "final-project";
const GRADED_ACTIVITY_RE =
  /<(?:FillBlank|WriteCode|PredictOutput|RunCode|FixBug|ArrangeCode|Mcq|BuildCheckpoint|SaveCheckpoint)\b/g;
const ANY_ACTIVITY_RE =
  /<(?:FillBlank|WriteCode|PredictOutput|RunCode|FixBug|ArrangeCode|Mcq|BuildCheckpoint|SaveCheckpoint|ChooseBuild)\b/g;

function lesson() {
  const read = readLesson(LESSON_SLUG);
  expect(read, "final-project should exist").not.toBeNull();
  return read!;
}

function explicitSteps(content: string): string[] {
  return [...content.matchAll(/<Step>([\s\S]*?)<\/Step>/g)].map(
    (match) => match[1]
  );
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

describe("final-project lesson structure", () => {
  it("is the capstone and plans four 40-minute sessions in 160 minutes", () => {
    const metas = readLessonMetas();
    const capstone = metas.find((meta) => meta.slug === LESSON_SLUG);
    expect(capstone, "final-project should exist").toBeDefined();
    expect(capstone!.sectionId).toBe("final-project");
    expect(capstone!.sectionOrder).toBe(8);
    expect(capstone!.order).toBe(1);
    expect(capstone!.estimatedMinutes).toBe(160);
    expect(capstone!.estimatedMinutes).toBe(4 * 40);

    expect(capstone!.prerequisites).toEqual(
      expect.arrayContaining(["datastore-testing", "upgrades", "clicker", "debugging"])
    );
    for (const slug of capstone!.prerequisites ?? []) {
      const earlier = metas.find((meta) => meta.slug === slug);
      expect(earlier, `prerequisite ${slug} should exist`).toBeDefined();
      const backward =
        earlier!.sectionOrder < capstone!.sectionOrder ||
        (earlier!.sectionOrder === capstone!.sectionOrder &&
          earlier!.order < capstone!.order);
      expect(backward, `${slug} should be taught before final-project`).toBe(true);
    }

    const copy = lesson().content;
    const headings = copy.match(/^## Session \d — .* \(40 minutes\)$/gm) ?? [];
    expect(headings).toHaveLength(4);
    expect(headings[0]).toMatch(/^## Session 1 —/);
    expect(headings[1]).toMatch(/^## Session 2 —/);
    expect(headings[2]).toMatch(/^## Session 3 —/);
    expect(headings[3]).toMatch(/^## Session 4 —/);
  });

  it("keeps dates out of the lesson", () => {
    const copy = lesson().content;
    expect(copy).not.toMatch(/\b(?:19|20)\d{2}\b/);
    expect(copy).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);
    expect(copy).not.toMatch(
      /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/
    );
  });

  it("lists an 8-item rubric that states how to check each item", () => {
    const copy = lesson().content;
    const start = copy.indexOf("## The 8-item rubric");
    const end = copy.indexOf("<Step>", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const rubric = copy.slice(start, end);
    const items = rubric.match(/^\d+\. \*\*[^*]+\*\* — .+$/gm) ?? [];
    expect(items).toHaveLength(8);
    expect(items.map((item) => item.match(/^(\d+)\./)?.[1])).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
    ]);
    for (const item of items) {
      const detail = item.split(" — ").slice(1).join(" — ").trim();
      expect(detail.length, `rubric item should spell out its check: ${item}`).toBeGreaterThan(40);
    }
    expect(rubric).toContain("Every item is checkable in Studio");
  });

  it("has eight graded steps, each with one graded activity in its own <Step>", () => {
    const copy = lesson().content;
    const steps = explicitSteps(copy);
    const graded = steps.filter((step) => detectGradedActivity(step));

    expect(graded).toHaveLength(8);
    expect(lesson().meta.activityCount).toBe(8);
    expect(lesson().meta.activitySteps).toHaveLength(8);

    for (const step of graded) {
      const variants = [
        ...step.matchAll(/<Variant\b[^>]*>([\s\S]*?)<\/Variant>/g),
      ].map((match) => match[1]);
      const variantCounts = variants.map(
        (variant) => (variant.match(GRADED_ACTIVITY_RE) ?? []).length
      );
      for (const count of variantCounts) {
        expect(count, "a variant holds at most one graded activity").toBeLessThanOrEqual(1);
      }
      const outside = step
        .replace(/<Variant\b[^>]*>[\s\S]*?<\/Variant>/g, "")
        .match(GRADED_ACTIVITY_RE) ?? [];
      if (outside.length > 0) {
        expect(outside, "a shared graded activity appears once in the step").toHaveLength(1);
        expect(variantCounts.filter((count) => count > 0)).toHaveLength(0);
      } else {
        expect(
          variantCounts.filter((count) => count > 0).length,
          "the step should gate on an activity in each build path"
        ).toBeGreaterThan(0);
      }
    }

    const preamble = copy.slice(0, copy.indexOf("<Step>"));
    expect(detectGradedActivity(preamble)).toBe(false);

    const split = splitLessonSource(copy);
    const gradedIndexes = split.flatMap((step, index) =>
      detectGradedActivity(step.source) ? [index] : []
    );
    expect(gradedIndexes).toEqual(lesson().meta.activitySteps);

    // Four sessions, two graded steps each: the session opener and the next block.
    for (const session of [1, 2, 3, 4]) {
      const index = steps.findIndex((step) =>
        step.includes(`## Session ${session} —`)
      );
      expect(index, `Session ${session} should open a step`).toBeGreaterThan(-1);
      expect(detectGradedActivity(steps[index])).toBe(true);
      expect(detectGradedActivity(steps[index + 1])).toBe(true);
    }

    const ungraded = steps.filter((step) => !detectGradedActivity(step));
    expect(ungraded).toHaveLength(3);
    expect(
      ungraded.filter((step) => step.includes("<ChooseBuild")).length
    ).toBe(1);
    expect(
      ungraded.filter((step) => /## Build checkpoint [12]\b/.test(step)).length
    ).toBe(2);
  });

  it("puts two ungraded build checkpoints between sessions", () => {
    const copy = lesson().content;
    const split = splitLessonSource(copy);
    const checkpoints = split
      .map((step, index) => ({ ...step, index }))
      .filter((step) => /^## Build checkpoint [12]\b/m.test(step.source));

    expect(checkpoints).toHaveLength(2);
    for (const checkpoint of checkpoints) {
      expect(checkpoint.hasActivity).toBe(false);
      expect(detectGradedActivity(checkpoint.source)).toBe(false);
      expect(checkpoint.source).not.toMatch(ANY_ACTIVITY_RE);
      expect(checkpoint.source).toMatch(/not graded/i);
    }

    const sessionIndex = (session: number) =>
      split.findIndex((step) =>
        new RegExp(`^## Session ${session} —`, "m").test(step.source)
      );
    const checkpointOne = checkpoints.find((step) =>
      /^## Build checkpoint 1\b/m.test(step.source)
    )!;
    const checkpointTwo = checkpoints.find((step) =>
      /^## Build checkpoint 2\b/m.test(step.source)
    )!;

    expect(sessionIndex(1)).toBeLessThan(checkpointOne.index);
    expect(checkpointOne.index).toBeLessThan(sessionIndex(2));
    expect(sessionIndex(3)).toBeLessThan(checkpointTwo.index);
    expect(checkpointTwo.index).toBeLessThan(sessionIndex(4));
    expect(copy).not.toContain("<BuildCheckpoint");
    expect(copy).not.toContain("<SaveCheckpoint");
  });

  it("includes a playtest matrix learners fill in", () => {
    const copy = lesson().content;
    const steps = explicitSteps(copy);
    const sessionFour = steps.find((step) =>
      step.includes("## Session 4 —")
    );
    expect(sessionFour, "Session 4 should open a step").toBeDefined();
    expect(sessionFour!).toContain("### Playtest matrix");

    const lines = sessionFour!.split(/\r?\n/);
    const tableStart = lines.findIndex((line) => line.trim().startsWith("|"));
    expect(tableStart).toBeGreaterThan(-1);
    const tableLines: string[] = [];
    for (let i = tableStart; i < lines.length; i += 1) {
      if (!lines[i].trim().startsWith("|")) break;
      tableLines.push(lines[i]);
    }

    expect(tableLines.length).toBeGreaterThanOrEqual(4);
    expect(tableCells(tableLines[0])).toEqual([
      "What to test",
      "Device or setup",
      "Working looks like",
      "Your result",
    ]);
    for (const cell of tableCells(tableLines[1])) {
      expect(cell).toMatch(/^:?-{3,}:?$/);
    }

    const rows = tableLines.slice(2).map(tableCells);
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (const row of rows) {
      expect(row, "each matrix row has four cells").toHaveLength(4);
      expect(row[0], "row names what to test").not.toBe("");
      expect(row[1], "row names a device or setup").not.toBe("");
      expect(row[2], "row states what working looks like").not.toBe("");
      expect(row[3], "Your result stays blank for the learner").toBe("");
    }

    const names = rows.map((row) => row[0]).join(" | ");
    for (const expected of [
      "Earn",
      "Spend",
      "Verify",
      "Fresh save",
      "Save and reload",
      "Two players",
      "Published save",
      "Small screen",
    ]) {
      expect(names, `playtest matrix should cover ${expected}`).toContain(expected);
    }
    expect(sessionFour!).toMatch(/Studio/);
    expect(sessionFour!).toMatch(/Published game/);
    expect(sessionFour!).toMatch(/fill in the \*\*Your result\*\* column/i);
  });

  it("keeps both build paths and the course's required systems", () => {
    const copy = lesson().content;
    for (const term of [
      "GameConfig",
      "GameMath",
      "SaveSystem",
      "Economy",
      "ClientUI",
      "ReplicatedStorage",
      "ServerScriptService",
      "StarterPlayerScripts",
      "leaderstats",
      "FireServer",
      "FireClient",
      "TweenService",
      "Pickups",
    ]) {
      expect(copy, `lesson should still cover ${term}`).toContain(term);
    }
    const tycoon = copy.match(/<Variant name="tycoon">/g) ?? [];
    const collector = copy.match(/<Variant name="collector">/g) ?? [];
    expect(tycoon.length).toBeGreaterThan(0);
    expect(collector.length).toBe(tycoon.length);
  });

  it("grades the playtest-matrix check and the final loop answer", () => {
    const steps = explicitSteps(lesson().content);
    const sessionFour = steps.find((step) =>
      step.includes("## Session 4 —")
    )!;
    const mcq = sessionFour.match(/<Mcq[\s\S]*?\/>/)?.[0];
    expect(mcq, "Session 4 should carry the playtest-matrix MCQs").toBeDefined();
    const answerIndex = Number(mcq!.match(/answer=\{(\d+)\}/)?.[1]);
    const optionsBlock = mcq!.match(/options=\{\[([\s\S]*?)\]\}/)?.[1] ?? "";
    const options = [...optionsBlock.matchAll(/"([^"]*)"/g)].map(
      (match) => match[1]
    );
    expect(options[answerIndex]).toContain("Published save");

    const finalStep = steps[steps.length - 1];
    const writeCode = finalStep.match(/<WriteCode[\s\S]*?\/>/)?.[0];
    expect(writeCode, "final step should grade the full playtest loop").toBeDefined();
    const answerBlock = writeCode!.match(/answer=\{\[\[([\s\S]*?)\]\]\}/)?.[1] ?? "";
    const answers = [...answerBlock.matchAll(/"([^"]*)"/g)].map(
      (match) => match[1]
    );
    expect(answers).toEqual(["earn", "spend", "verify", "save", "reload"]);
    const answerSpec = [answers];
    expect(isAnswerCorrect(answers.join("\n"), answerSpec)).toBe(true);
    expect(isAnswerCorrect("Earn\nSpend\nVerify\nSave\nReload", answerSpec)).toBe(true);
    expect(isAnswerCorrect("earn", answerSpec)).toBe(false);
    expect(isAnswerCorrect("spend\nearn\nverify\nsave\nreload", answerSpec)).toBe(false);
  });
});
