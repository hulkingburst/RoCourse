import { describe, expect, it } from "vitest";
import { isStepSolved } from "@/components/lessons/stepper-solved";

describe("isStepSolved", () => {
  it("counts a finished lesson as solved when it is not replaying", () => {
    expect(isStepSolved(true, false, {}, 0)).toBe(true);
  });

  it("ignores the finished lesson while replaying", () => {
    expect(isStepSolved(true, true, {}, 0)).toBe(false);
  });

  it("still counts a step solved in the replay itself", () => {
    expect(isStepSolved(true, true, { 0: true }, 0)).toBe(true);
    expect(isStepSolved(true, true, { 1: true }, 0)).toBe(false);
  });

  it("keeps solved state separate per step", () => {
    const solvedSteps = { 0: true };
    expect(isStepSolved(false, false, solvedSteps, 0)).toBe(true);
    expect(isStepSolved(false, false, solvedSteps, 1)).toBe(false);
    expect(isStepSolved(false, false, solvedSteps, 4)).toBe(false);
    expect(isStepSolved(false, false, solvedSteps, 5)).toBe(false);
  });
});
