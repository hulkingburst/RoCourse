import { describe, expect, it } from "vitest";
import {
  answerPreview,
  isAnswerCorrect,
  isAnswerMatch,
  isNumericAnswer,
  joinGapAnswers,
  splitPromptGaps,
} from "@/components/activities/grading";

describe("isAnswerCorrect", () => {
  it("ignores case, spacing, semicolons, and comments", () => {
    expect(isAnswerCorrect("  PRINT('HELLO')  ", "print('hello')")).toBe(true);
    expect(isAnswerCorrect("print(1); -- explain", "print(1)")).toBe(true);
    expect(isAnswerCorrect("local x = 5", "local x=5")).toBe(true);
  });

  it("accepts any one line of a flat answer list", () => {
    const answer = ["print(1)", "print(2)"];
    expect(isAnswerCorrect("print(2)", answer)).toBe(true);
    expect(isAnswerCorrect("print(3)", answer)).toBe(false);
  });

  it("accepts the lines of a flat list typed together", () => {
    expect(
      isAnswerCorrect("local x = 1\nprint(x)", ["local x = 1", "print(x)"])
    ).toBe(true);
  });

  it("treats a leading local as optional unless strictLocal is set", () => {
    expect(isAnswerCorrect("speed = 10", "local speed = 10")).toBe(true);
    expect(
      isAnswerCorrect("speed = 10", "local speed = 10", { strictLocal: true })
    ).toBe(false);
  });

  it("accepts a one-line answer typed inside matching quotes", () => {
    expect(isAnswerCorrect('"hello"', "hello")).toBe(true);
  });

  it("checks each alternative in a nested list", () => {
    const answer = [
      ["print(1)", "print(2)"],
      ["print(3)"],
    ];
    expect(isAnswerCorrect("print(1)\nprint(2)", answer)).toBe(true);
    expect(isAnswerCorrect("print(3)", answer)).toBe(true);
    expect(isAnswerCorrect("print(4)", answer)).toBe(false);
  });

  it("rejects an empty answer", () => {
    expect(isAnswerCorrect("   ", "print(1)")).toBe(false);
  });
});

describe("normalization", () => {
  it("ignores case and extra whitespace in the accepted-answer fallback", () => {
    expect(isAnswerCorrect("  local   COINS = 0  ", "local coins = 0")).toBe(true);
    expect(isAnswerCorrect("PRINT( 'HELLO' )", "print('hello')")).toBe(true);
  });
});

describe("fill-in-the-blank gaps", () => {
  const prompt = "The three pillars are server ____, client ____, and ____ data.";

  it("splits a three-gap prompt into a part per gap", () => {
    expect(splitPromptGaps(prompt)).toEqual([
      "The three pillars are server ",
      ", client ",
      ", and ",
      " data.",
    ]);
  });

  it("scores one answer per gap as the accepted answer", () => {
    const answer = "authority / polish / persistent";
    expect(
      isAnswerCorrect(joinGapAnswers(["authority", "polish", "persistent"]), answer)
    ).toBe(true);
    expect(
      isAnswerCorrect(joinGapAnswers(["authority", "polish", "wrong"]), answer)
    ).toBe(false);
  });
});

describe("isNumericAnswer", () => {
  it("compares trimmed numeric input", () => {
    expect(isNumericAnswer(" 42 ", 42)).toBe(true);
    expect(isNumericAnswer("4 2", 42)).toBe(false);
    expect(isNumericAnswer("", 0)).toBe(false);
  });
});

describe("isAnswerMatch", () => {
  it("accepts a number written with leading zeroes", () => {
    expect(isAnswerMatch("042", ["42"])).toBe(true);
    expect(isAnswerMatch("41", ["42"])).toBe(false);
  });
});

describe("answerPreview", () => {
  it("shows a whole snippet on separate lines", () => {
    expect(answerPreview(["local x = 1", "print(x)"])).toBe("local x = 1\nprint(x)");
  });

  it("shows the first alternative of a nested list", () => {
    expect(
      answerPreview([
        ["print(1)", "print(2)"],
        ["print(3)"],
      ])
    ).toBe("print(1)\nprint(2)");
  });
});
