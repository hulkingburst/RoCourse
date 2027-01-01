import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isAnswerCorrect,
  joinGapAnswers,
  splitPromptGaps,
} from "@/components/activities/grading";

const LESSON_DIR = path.join(process.cwd(), "content", "lessons");
const LESSONS = readdirSync(LESSON_DIR).filter((file) => file.endsWith(".mdx"));

/** Text of a JSX string prop: `{`...`}`, "..." or '...'. Null when absent. */
function propText(block: string, name: string): string | null {
  const braced = block.match(new RegExp(`${name}=\\{\`([\\s\\S]*?)\`\\}`));
  if (braced) return braced[1];
  const quoted = block.match(new RegExp(`${name}=(?:"([^"]*)"|'([^']*)')`));
  if (quoted) return quoted[1] ?? quoted[2] ?? null;
  return null;
}

function sourceOf(file: string): string {
  return readFileSync(path.join(LESSON_DIR, file), "utf8").replace(/\r\n?/g, "\n");
}

function fillBlankBlocks(source: string): string[] {
  return source.match(/<FillBlank\b[\s\S]*?\/>/g) ?? [];
}

describe("fill-in-the-blank content", () => {
  /**
   * `FillBlank` renders one input per `____` gap and disables Check while there
   * are none, so a prompt without a gap renders no input and cannot be solved.
   * Six lessons shipped that way, reported first on `string-patterns` step 1.
   */
  it("gives every prompt a gap to type in", () => {
    const missing: string[] = [];
    for (const file of LESSONS) {
      fillBlankBlocks(sourceOf(file)).forEach((block, index) => {
        const prompt = propText(block, "prompt") ?? "";
        if (!prompt.includes("____")) {
          missing.push(`${file} #${index + 1}: ${prompt}`);
        }
      });
    }
    expect(missing).toEqual([]);
  });

  it("accepts the reported string-patterns step-1 answer in its single input", () => {
    const block = fillBlankBlocks(sourceOf("string-patterns.mdx"))[0];
    expect(block).toBeDefined();
    const prompt = propText(block, "prompt") ?? "";
    const answer = propText(block, "answer") ?? "";

    // One gap gives two prompt parts, so the page renders exactly one input.
    expect(splitPromptGaps(prompt)).toHaveLength(2);
    expect(isAnswerCorrect(joinGapAnswers(["7, 11"]), answer)).toBe(true);
    expect(isAnswerCorrect(joinGapAnswers(["7,11"]), answer)).toBe(true);
    expect(isAnswerCorrect(joinGapAnswers(["7"]), answer)).toBe(false);
    expect(isAnswerCorrect(joinGapAnswers(["8, 12"]), answer)).toBe(false);
  });

  it("gives a multi-gap prompt one input per accepted answer part", () => {
    const problems: string[] = [];
    for (const file of LESSONS) {
      for (const block of fillBlankBlocks(sourceOf(file))) {
        const prompt = propText(block, "prompt");
        const answer = propText(block, "answer");
        // Array answers list alternatives; only the "a / b" form marks gaps.
        if (!prompt || !answer || !answer.includes(" / ")) continue;
        const accepted = answer.split(" / ");
        const gaps = splitPromptGaps(prompt).length - 1;
        if (gaps !== accepted.length) {
          problems.push(`${file}: ${accepted.length} accepted parts, ${gaps} gaps`);
        } else if (!isAnswerCorrect(joinGapAnswers(accepted), answer)) {
          problems.push(`${file}: the accepted parts are rejected when typed in`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
